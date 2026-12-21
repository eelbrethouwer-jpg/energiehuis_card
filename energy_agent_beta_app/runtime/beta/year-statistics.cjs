'use strict';
// Leest de uurstatistieken voor de vergelijking met vorig jaar (alleen lezen via de StatsSocket-allowlist) en bouwt per kanaal één uurkaart uit:
// de geïmporteerde historie energiehuis:* (tot en met 1 dec 2026) en de live sensoren (vanaf 16 dec 2026). Elke bron wordt apart verschild; ze worden pas daarna samengevoegd.
const {hourlyChanges,merge,compareYears,yearAdvice}=require('./year-comparison.cjs');
const HOUR=3600e3,DAY=24*HOUR;
const DEFAULT_SOURCES=Object.freeze({
  gridImportKwh:{history:['energiehuis:p1_import_t1','energiehuis:p1_import_t2'],live:['sensor.p1_meter_energie_import']},
  gridExportKwh:{history:['energiehuis:p1_export_t1','energiehuis:p1_export_t2'],live:['sensor.p1_meter_energie_export']},
  practiceImportKwh:{history:['energiehuis:practice_import'],live:['sensor.praktijkruimte_kwh_meter_energie_import']},
  gasM3:{history:['energiehuis:gas'],live:['sensor.gas_meter_gas']}});
const DEFAULT_TEMPERATURE='sensor.home_cloud_outdoor_temperature';
const ms=v=>typeof v==='number'?(v>1e11?v:v*1000):Number.isFinite(Date.parse(v))?Date.parse(v):null;
async function rows(socket,id,now,lookbackDays,type){
  const res=await socket.request('recorder/statistics_during_period',{start_time:new Date(now-lookbackDays*DAY).toISOString(),end_time:new Date(now).toISOString(),statistic_ids:[id],period:'hour',types:[type]});
  return (res?.[id]||[]).map(r=>({t:ms(r.start),v:r[type]})).filter(r=>r.t!==null&&typeof r.v==='number'&&Number.isFinite(r.v)).sort((a,b)=>a.t-b.t);
}
async function readYearComparison({socket,now,sources=DEFAULT_SOURCES,temperatureId=DEFAULT_TEMPERATURE,lookbackDays=400}){
  const out={at:new Date(now).toISOString(),comparison:null,advice:[],inventory:[],errors:[]};
  let known=new Set();
  try{const list=await socket.request('recorder/list_statistic_ids',{});known=new Set((list||[]).map(x=>x.statistic_id));}catch(e){out.errors.push('statistiekenlijst: '+e.message);}
  const channels={};
  for(const [name,spec] of Object.entries(sources)){
    const inv={channel:name,history:false,live:false,reason:null};out.inventory.push(inv);
    const parts=[];
    for(const kind of ['history','live']){
      const ids=spec[kind]||[],missing=known.size?ids.filter(id=>!known.has(id)):[];
      if(!ids.length||missing.length){inv[kind]=false;if(missing.length)inv.reason=(inv.reason?inv.reason+'; ':'')+kind+': geen statistiek '+missing.join(', ');continue;}
      try{const lists=[];for(const id of ids)lists.push((await rows(socket,id,now,lookbackDays,'sum')).map(r=>({t:r.t,sum:r.v})));
        if(lists.every(l=>l.length)){parts.push(hourlyChanges(lists));inv[kind]=true;}}
      catch(e){out.errors.push(`${name}/${kind}: ${e.message}`);}
    }
    if(parts.length)channels[name]=merge(...parts);        // live is de laatste kaart en wint bij overlap
  }
  let temperature=null;
  try{const r=await rows(socket,temperatureId,now,lookbackDays,'mean');if(r.length)temperature=new Map(r.map(x=>[x.t,x.v]));}catch(e){out.errors.push('buitentemperatuur: '+e.message);}
  out.comparison=compareYears({now,channels,temperature});out.advice=yearAdvice(out.comparison);
  return out;
}
module.exports={readYearComparison,DEFAULT_SOURCES,DEFAULT_TEMPERATURE};
