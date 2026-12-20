'use strict';
// Leest historisch verbruik per kalendermaand uit de eigen langetermijnstatistieken `energiehuis:*` (alleen lezen, via de bestaande StatsSocket-allowlist) en geeft het in dezelfde vorm als de app-optie
// `historical_usage_json` terug (schema historical-usage/1), gevalideerd met validateUsage. Geen schrijfacties, geen geldbedragen, geen schatting.
// Regels: een uur telt alleen als zijn statistiekrij bestaat EN de rij ervoor precies één uur eerder staat (anders is het verbruik van dat uur niet te scheiden van een gat). Een dag telt alleen als alle uren
// (23, 24 of 25) bekend zijn. Een maand somt alleen bekende dagen; een kanaal zonder bekende dag is niet aanwezig (nooit 0). knownDays = minimum over de aanwezige kanalen.
const {dateKey}=require('../energy/time.cjs');
const {validateUsage,SCHEMA}=require('./historical-usage.cjs');
const HOUR=3600e3,DAY=24*HOUR;
// Standaardbronnen: de statistieken die de historische import (tools/historical-import) aanmaakt. Netafname en teruglevering zijn T1+T2; praktijkruimte wordt nooit bij het net opgeteld.
const DEFAULT_SOURCES=Object.freeze({
  gridImportKwh:{ids:['energiehuis:p1_import_t1','energiehuis:p1_import_t2'],unit:'kWh'},
  gridExportKwh:{ids:['energiehuis:p1_export_t1','energiehuis:p1_export_t2'],unit:'kWh'},
  practiceImportKwh:{ids:['energiehuis:practice_import'],unit:'kWh'},
  gasM3:{ids:['energiehuis:gas'],unit:'m³'}});
const ms=v=>typeof v==='number'?(v>1e11?v:v*1000):Number.isFinite(Date.parse(v))?Date.parse(v):null;
const normUnit=u=>u==='m3'?'m³':u;
const hoursIn=(()=>{const memo=new Map();return key=>{if(memo.has(key))return memo.get(key);const [y,m,d]=key.split('-').map(Number),base=Date.UTC(y,m-1,d);let n=0;for(let t=base-4*HOUR;t<=base+28*HOUR;t+=HOUR)if(dateKey(t)===key)n++;memo.set(key,n);return n;};})();
const daysInMonth=key=>{const [y,m]=key.split('-').map(Number);return new Date(Date.UTC(y,m,0)).getUTCDate();};
// rowsBySource: [[{start,sum}...], ...] (één lijst per bron, oplopend). Geeft {month:{value,knownDays}} voor één kanaal.
function channelMonths(rowsBySource){
  const maps=rowsBySource.map(rows=>new Map(rows.map(r=>[r.t,r.sum])));
  const hours=[...maps[0].keys()].filter(t=>maps.every(m=>m.has(t))).sort((a,b)=>a-b);
  const total=t=>maps.reduce((a,m)=>a+m.get(t),0);
  const dayHours=new Map(),dayValue=new Map();
  for(let i=1;i<hours.length;i++){
    if(hours[i]-hours[i-1]!==HOUR)continue;
    const change=total(hours[i])-total(hours[i-1]);
    if(!(change>=-1e-9))continue;                                   // dalende teller: dit uur niet gebruiken
    const day=dateKey(hours[i]);dayHours.set(day,(dayHours.get(day)||0)+1);dayValue.set(day,(dayValue.get(day)||0)+Math.max(0,change));
  }
  const months={};
  for(const [day,n] of dayHours){if(n!==hoursIn(day))continue;const m=day.slice(0,7),o=months[m]||(months[m]={value:0,knownDays:0});o.value+=dayValue.get(day);o.knownDays++;}
  for(const o of Object.values(months))o.value=Math.round(o.value*1000)/1000;
  return months;
}
async function readUsageStatistics({socket,now,sources=DEFAULT_SOURCES,lookbackDays=1500}){
  const out={at:new Date(now).toISOString(),usage:null,inventory:[],errors:[]};
  let ids;try{ids=await socket.request('recorder/list_statistic_ids',{});}catch(e){out.errors.push('statistiek-inventaris: '+e.message);return out;}
  const byId=new Map((ids||[]).map(x=>[x.statistic_id,x]));
  const perChannel={};
  for(const [channel,spec] of Object.entries(sources)){
    const inv={channel,ids:spec.ids,available:false,reason:null,from:null,to:null};out.inventory.push(inv);
    const missing=spec.ids.filter(id=>!byId.has(id));
    if(missing.length){inv.reason='geen statistiek: '+missing.join(', ');continue;}
    const badUnit=spec.ids.filter(id=>normUnit(byId.get(id).statistics_unit_of_measurement)!==normUnit(spec.unit));
    if(badUnit.length){inv.reason=`eenheid wijkt af van ${spec.unit}: ${badUnit.join(', ')}`;continue;}
    try{
      const lists=[];
      for(const id of spec.ids){
        const res=await socket.request('recorder/statistics_during_period',{start_time:new Date(now-lookbackDays*DAY).toISOString(),end_time:new Date(now).toISOString(),statistic_ids:[id],period:'hour',types:['sum']});
        lists.push((res?.[id]||[]).map(r=>({t:ms(r.start),sum:typeof r.sum==='number'&&Number.isFinite(r.sum)?r.sum:null})).filter(r=>r.t!==null&&r.sum!==null).sort((a,b)=>a.t-b.t));
      }
      if(lists.some(l=>!l.length)){inv.reason='statistiek bevat geen rijen';continue;}
      perChannel[channel]=channelMonths(lists);inv.available=true;
      inv.from=new Date(Math.max(...lists.map(l=>l[0].t))).toISOString();inv.to=new Date(Math.min(...lists.map(l=>l.at(-1).t))+HOUR).toISOString();
    }catch(e){out.errors.push(`${channel}: ${e.message}`);}
  }
  const keys=[...new Set(Object.values(perChannel).flatMap(m=>Object.keys(m)))].sort(),months={};
  for(const k of keys){
    const present=Object.entries(perChannel).filter(([,m])=>m[k]&&m[k].knownDays>0);if(!present.length)continue;
    const o={};for(const [ch,m] of present)o[ch]=m[k].value;
    o.knownDays=Math.min(...present.map(([,m])=>m[k].knownDays));o.daysInMonth=daysInMonth(k);months[k]=o;
  }
  if(!Object.keys(months).length){if(!out.errors.length)out.errors.push('geen bruikbare maanden in de statistieken energiehuis:*');return out;}
  try{out.usage=validateUsage({schema:SCHEMA,source:'recorder-statistieken energiehuis:*',timezone:'Europe/Amsterdam',months});}
  catch(e){out.errors.push(String(e.message||e));}
  return out;
}
module.exports={readUsageStatistics,channelMonths,DEFAULT_SOURCES};
