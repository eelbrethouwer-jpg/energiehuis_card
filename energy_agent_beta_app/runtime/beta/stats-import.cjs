'use strict';
// Idempotente import van historie uit de langetermijnstatistieken van Home Assistant (alleen lezen).
//  * Prijs: uurgemiddelden worden per uur in de bestaande History gezet ZONDER live of eerder gemeten waarden te overschrijven (herkomst 'statistiek'); opnieuw importeren verandert niets.
//  * Maandkosten (elektriciteit, gas): per maand het maximum van de maandsensor; een opnieuw geïmporteerde maand VERVANGT dezelfde sleutel (nooit optellen). Een sensor die cumulatief lijkt te zijn
//    (drie of meer opeenvolgende stijgende maxima) wordt niet geïmporteerd. Maanden vóór de start van het huidige contract worden gemarkeerd en tellen niet mee.
//  * Er worden alleen statistieken van de ingestelde entiteiten opgevraagd. De uitkomst bevat een inventaris voor Beheer: wat is beschikbaar, van wanneer tot wanneer, wat is overgenomen of overgeslagen.
const {dateKey}=require('../energy/time.cjs');
const HOUR=3600e3,DAY=24*HOUR,QUARTER=900000;
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const ms=v=>typeof v==='number'?(v>1e11?v:v*1000):Number.isFinite(Date.parse(v))?Date.parse(v):null;
const priceOf=(v,unit)=>{const n=num(v);if(n===null)return null;const u=String(unit||'').toLowerCase();if(u.includes('mwh'))return n/1000;if(u.includes('cent')||u.includes('ct/'))return n/100;return Math.abs(n)>10?n/1e7:n;};
async function importStatistics({socket,entities,history,now,contractStart=null,days=395,previous={}}){
  const out={at:new Date(now).toISOString(),inventory:[],price:null,months:{imported:{},skipped:[]},errors:[]};
  let ids=[];
  try{ids=await socket.request('recorder/list_statistic_ids',{});}catch(e){out.errors.push('statistiek-inventaris: '+e.message);return out;}
  const byId=new Map((ids||[]).map(x=>[x.statistic_id,x]));
  const wanted=[['price',entities.price],['electricityCostMonth',entities.electricityCostMonth],['gasCostMonth',entities.gasCostMonth],['electricityCostToday',entities.electricityCostToday],['charger',entities.charger],['solar',entities.solar],['net',entities.net],['gasToday',entities.gasToday]].filter(([,id])=>id);
  for(const [role,id] of wanted){const s=byId.get(id);out.inventory.push({role,entity:id,available:!!s,unit:s?.statistics_unit_of_measurement||null,hasMean:!!s?.has_mean,hasSum:!!s?.has_sum});}
  const query=(statistic_ids,period,types,start)=>socket.request('recorder/statistics_during_period',{start_time:new Date(start).toISOString(),end_time:new Date(now).toISOString(),statistic_ids,period,types});
  // --- prijs per uur
  const pid=entities.price;
  if(pid&&byId.has(pid)){
    try{
      const res=await query([pid],'hour',['mean'],now-days*DAY),rows=res?.[pid]||[],unit=byId.get(pid).statistics_unit_of_measurement;
      let added=0,existing=0,bad=0,first=null,last=null;
      for(const r of rows){const t=ms(r.start),p=priceOf(r.mean,unit);if(t===null||p===null||!(p>-5&&p<5)){bad++;continue;}
        const key=new Date(Math.floor(t/HOUR)*HOUR).toISOString(),had=history.data.hours[key]?.price?.some(v=>v!==null);
        for(let q=0;q<4;q++)history.setQuarter('price',Math.floor(t/HOUR)*HOUR+q*QUARTER,p,{overwrite:false,origin:'statistiek'});
        if(had)existing++;else added++;first=first===null?t:Math.min(first,t);last=last===null?t:Math.max(last,t);}
      out.price={entity:pid,rows:rows.length,addedHours:added,alreadyPresentHours:existing,rejected:bad,from:first&&new Date(first).toISOString(),to:last&&new Date(last+HOUR).toISOString(),origin:'statistiek (uurgemiddelde); eigen en live metingen blijven staan'};
      if(added)history.dirty=true;
    }catch(e){out.errors.push('prijsstatistiek: '+e.message);}
  }else if(pid)out.price={entity:pid,rows:0,reason:'geen langetermijnstatistiek voor deze sensor (Home Assistant bewaart die alleen voor sensoren met state_class)'};
  // --- maandkosten
  const monthly={};
  for(const [role,id,field] of [['electricityCostMonth',entities.electricityCostMonth,'electricityEur'],['gasCostMonth',entities.gasCostMonth,'gasEur']]){
    if(!id)continue;if(!byId.has(id)){out.months.skipped.push({entity:id,reason:'geen langetermijnstatistiek beschikbaar'});continue;}
    try{
      const res=await query([id],'month',['max','state'],now-730*DAY),rows=(res?.[id]||[]).map(r=>({t:ms(r.start),v:num(r.max)??num(r.state)})).filter(r=>r.t!==null&&r.v!==null).sort((a,b)=>a.t-b.t);
      const keys=rows.map(r=>dateKey(r.t+3*HOUR).slice(0,7)),vals=rows.map(r=>r.v);
      let rising=0;for(let i=1;i<vals.length;i++)rising=vals[i]>vals[i-1]?rising+1:0;
      // Een maandsensor die zes maanden achter elkaar stijgt, loopt niet elke maand terug naar nul: waarschijnlijk cumulatief. Bij minder maanden is dat niet te onderscheiden van een gewoon seizoenspatroon;
      // dan wordt het maandmaximum overgenomen met de vermelding van die aanname.
      if(vals.length>=6&&rising>=5){out.months.skipped.push({entity:id,reason:'sensor lijkt cumulatief (de maximumwaarden stijgen zes maanden achter elkaar): niet geïmporteerd'});continue;}
      const nowKey=dateKey(now).slice(0,7);
      rows.forEach((r,i)=>{const k=keys[i];if(k>=nowKey)return;(monthly[k]||={})[field]=Math.round(r.v*100)/100;});
    }catch(e){out.errors.push(`maandstatistiek ${id}: ${e.message}`);}
  }
  for(const [k,v] of Object.entries(monthly)){
    const measured=history.data.months?.[k];                                   // een door de agent zelf gemeten maand gaat voor
    out.months.imported[k]={...v,source:'import_statistiek',assumption:'maandmaximum van de maandsensor; controleer of de sensor elke maand op nul begint',importedAt:out.at,otherContract:contractStart!==null&&k<contractStart,measuredByAgent:!!(measured&&measured.electricityMonth!==undefined)};
  }
  return out;
}
module.exports={importStatistics};
