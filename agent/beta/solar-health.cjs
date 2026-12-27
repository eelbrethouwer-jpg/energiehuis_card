'use strict';
// Gezondheidscheck zonnepanelen (alleen lezen): vergelijkt de beste (zonnigste) dagen van de laatste weken met dezelfde datums in eerdere jaren, uit de uurstatistieken van het PV-vermogen.
// Er is geen weerbron: "zonnig" is daarom de gemiddelde opbrengst van de beste dagen in een blok van drie weken, zodat een bewolkte week niets verandert. Een daling telt pas als
// TWEE opeenvolgende blokken lager zijn. Alleen maart t/m september; daarbuiten blijft de laatste beoordeling van het seizoen staan. Ontbrekende uren tellen nooit als nul.
const HOUR=3600e3,DAY=24*HOUR;
const BLOCK_DAYS=21,MIN_DAYS=14,BEST_DAYS=3,DROP_PCT=15,YEARS=5;
// Vast venster rond de zonnemiddag in UTC (onafhankelijk van zomertijd). Een dag telt alleen als al deze uren gemeten zijn.
const HOURS=Object.freeze([8,9,10,11,12,13,14]);
const FACTOR=Object.freeze({W:0.001,kW:1});
const ms=v=>typeof v==='number'?(v>1e11?v:v*1000):Date.parse(v);
const date=t=>new Date(t).toISOString().slice(0,10);
// rows: [{t, kw}] per uur. Uitkomst: dag (UTC) → kWh in het venster, alleen volledige dagen.
function dailyYield(rows){
  const days=new Map();
  for(const {t,kw} of rows){const d=new Date(t),h=d.getUTCHours();if(!HOURS.includes(h)||!Number.isFinite(kw))continue;const key=date(t);if(!days.has(key))days.set(key,new Map());days.get(key).set(h,Math.max(0,kw));}
  return new Map([...days].filter(([,v])=>v.size===HOURS.length).map(([k,v])=>[k,[...v.values()].reduce((a,b)=>a+b,0)]));
}
// Einde (exclusief) van de laatste periode die volledig binnen maart t/m september valt.
function seasonEnd(now){
  const today=Math.floor(now/DAY)*DAY,y=new Date(today).getUTCFullYear();
  if(today>=Date.UTC(y,9,1))return Date.UTC(y,9,1);
  return today-2*BLOCK_DAYS*DAY>=Date.UTC(y,2,1)?today:Date.UTC(y-1,9,1);
}
const shift=(t,years)=>{const d=new Date(t);return Date.UTC(d.getUTCFullYear()-years,d.getUTCMonth(),d.getUTCDate());};
function best(days,from,to){
  const values=[];for(let t=from;t<to;t+=DAY){const v=days.get(date(t));if(v!==undefined)values.push(v);}
  if(values.length<MIN_DAYS)return {days:values.length,kwh:null};
  return {days:values.length,kwh:values.sort((a,b)=>b-a).slice(0,BEST_DAYS).reduce((a,b)=>a+b,0)/BEST_DAYS};
}
const median=list=>{const s=[...list].sort((a,b)=>a-b),m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2;};
const r1=x=>Math.round(x*10)/10,nl=x=>String(x).replace('.',',');
function assess(days,now){
  const end=seasonEnd(now),blocks=[];
  const base={at:new Date(now).toISOString(),from:date(end-2*BLOCK_DAYS*DAY),to:date(end-DAY),blocks};
  for(const i of [1,0]){
    const to=end-i*BLOCK_DAYS*DAY,from=to-BLOCK_DAYS*DAY,current=best(days,from,to);
    const refs=[];for(let k=1;k<=YEARS;k++){const r=best(days,shift(from,k),shift(to,k));if(r.kwh!==null&&r.kwh>0)refs.push({year:new Date(from).getUTCFullYear()-k,kwh:r.kwh});}
    if(current.kwh===null)return {...base,status:'insufficient',reason:`te weinig volledig gemeten dagen tussen ${date(from)} en ${date(to-DAY)} (${current.days}, minimaal ${MIN_DAYS})`};
    if(!refs.length)return {...base,status:'insufficient',reason:`nog geen eerder jaar met minstens ${MIN_DAYS} gemeten dagen in dezelfde periode (${date(from).slice(5)} t/m ${date(to-DAY).slice(5)})`};
    const reference=median(refs.map(r=>r.kwh));
    blocks.push({from:date(from),to:date(to-DAY),days:current.days,bestKwh:r1(current.kwh),referenceKwh:r1(reference),years:refs.map(r=>r.year),diffPct:r1((current.kwh/reference-1)*100)});
  }
  const low=blocks.filter(b=>b.diffPct<=-DROP_PCT),dropPct=r1(-(blocks[0].diffPct+blocks[1].diffPct)/2);
  const span=`${base.from} t/m ${base.to}`;
  if(low.length===2)return {...base,status:'drop',dropPct,text:`De zonnepanelen leveren op zonnige dagen ongeveer ${nl(dropPct)}% minder dan in dezelfde periode in eerdere jaren (${span}). Controleer op vuil, nieuwe schaduw, een uitgevallen streng of een begrensde omvormer.`};
  return {...base,status:'ok',text:low.length?`Eén van de twee periodes ligt ${DROP_PCT}% of meer lager (${span}); dat is nog geen blijvende daling.`:`Geen blijvende daling op zonnige dagen (${span}).`};
}
async function readSolarHealth({socket,entity,now}){
  const stop=reason=>({at:new Date(now).toISOString(),status:'insufficient',reason,entity:entity||null,blocks:[]});
  if(!entity)return stop('geen zonnesensor ingesteld');
  const meta=((await socket.request('recorder/list_statistic_ids',{}))||[]).find(x=>x.statistic_id===entity);
  if(!meta)return stop('geen langetermijnstatistiek voor '+entity);
  const unit=meta.statistics_unit_of_measurement,factor=FACTOR[unit];
  if(!factor)return stop(`eenheid van ${entity} is ${unit||'onbekend'}; verwacht W of kW`);
  const res=await socket.request('recorder/statistics_during_period',{start_time:new Date(now-(YEARS*366+60)*DAY).toISOString(),end_time:new Date(now).toISOString(),statistic_ids:[entity],period:'hour',types:['mean']});
  const rows=(res?.[entity]||[]).filter(r=>typeof r.mean==='number').map(r=>({t:ms(r.start),kw:r.mean*factor})).filter(r=>Number.isFinite(r.t));
  return {...assess(dailyYield(rows),now),entity};
}
module.exports={dailyYield,seasonEnd,assess,readSolarHealth,BLOCK_DAYS,DROP_PCT};
