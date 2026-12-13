'use strict';
// Toekomstige prijzen uit de attributen van een bestaande HA-prijssensor. Zelfde veldherkenning als
// ehQtForecastEntries in de kaart (pariteit is getest). Onbekende prijzen worden nooit aangevuld.
const num=v=>{const n=typeof v==='number'?v:(typeof v==='string'&&v.trim()!==''?Number(v.trim().replace(',','.')):NaN);return Number.isFinite(n)?n:null;};
function entries(entity){
  if(!entity)return [];
  const a=entity.attributes||{},unit=String(a.unit_of_measurement||'').toLowerCase();
  const raw=[].concat(...['forecast','prices','data','raw_today','raw_tomorrow'].map(k=>Array.isArray(a[k])?a[k]:[]));
  const convert=v=>{const n=num(v);if(n===null)return null;if(unit.includes('mwh'))return n/1000;if(unit.includes('cent')||unit.includes('ct/'))return n/100;return n;};
  return raw.map(x=>{
    const t=Date.parse(((x&&(x.start_date??x.start??x.start_time??x.startsAt??x.datetime??x.time??x.from??x.date))??'')+'');
    let v=x&&(x.price_tax_included??x.price_incl_tax??x.price??x.value??x.price_per_kwh??x.tariff??x.amount);
    if(v&&typeof v==='object')v=v.amount??v.value;
    return {t,p:convert(v)};
  }).filter(x=>Number.isFinite(x.t)&&x.p!==null&&x.p>-5&&x.p<5);
}
// Toekomstige blokken vanaf `now`; het lopende blok wordt ingekort. Gaten blijven gaten.
function priceSlots(entity,now){
  const unique=new Map();
  for(const e of entries(entity))if(!unique.has(e.t))unique.set(e.t,e.p);
  const sorted=[...unique].sort((a,b)=>a[0]-b[0]);
  if(sorted.length<2)return [];
  let step=Infinity;
  for(let i=1;i<sorted.length;i++)step=Math.min(step,sorted[i][0]-sorted[i-1][0]);
  step=step<=15*60000?15*60000:step<=30*60000?30*60000:3600000;
  return sorted.filter(([t])=>t+step>now).map(([t,p])=>{const start=Math.max(t,now);return {start,durationMinutes:(t+step-start)/60000,priceEurKwh:p};}).filter(x=>x.durationMinutes>=1);
}
// De sensor zelf moet beschikbaar en recent zijn; oude forecast-attributen alleen zijn geen actuele prijsinformatie.
// Een uurtarief blijft langer geldig dan een vermogensmeting, daarom een ruimere grens (standaard 2 uur).
function priceHealth(entity,now,maxAgeMinutes=120){
  if(!entity)return {ok:false,reason:'De prijssensor ontbreekt.'};
  const state=String(entity.state??'').trim().toLowerCase();
  if(num(state)===null)return {ok:false,reason:'De prijssensor is niet beschikbaar.'};
  const seen=Date.parse(entity.last_reported||entity.last_updated||entity.last_changed||'');
  if(!Number.isFinite(seen))return {ok:false,reason:'De prijssensor heeft geen geldig tijdstip.'};
  if(seen>now+60000)return {ok:false,reason:'Het tijdstip van de prijssensor ligt in de toekomst.'};
  if(now-seen>maxAgeMinutes*60000)return {ok:false,reason:`De prijsgegevens zijn ouder dan ${maxAgeMinutes} minuten.`,lastSeen:new Date(seen).toISOString()};
  return {ok:true,lastSeen:new Date(seen).toISOString()};
}
module.exports={entries,priceSlots,priceHealth};
