'use strict';
// Toekomstige prijzen uit de attributen van een bestaande HA-prijssensor. Zelfde veldherkenning als
// ehQtForecastEntries in de kaart (pariteit is getest). Onbekende prijzen worden nooit aangevuld.
const {dateKey}=require('./time.cjs');
const num=v=>{const n=typeof v==='number'?v:(typeof v==='string'&&v.trim()!==''?Number(v.trim().replace(',','.')):NaN);return Number.isFinite(n)?n:null;};
// Zelfde uitkomst als de kaart; de bron van ieder record gaat alleen intern mee.
const entries=entity=>tagged(entity).map(({t,p})=>({t,p}));
function tagged(entity){
  if(!entity)return [];
  const a=entity.attributes||{},unit=String(a.unit_of_measurement||'').toLowerCase();
  const raw=['forecast','prices','data','raw_today','raw_tomorrow'].flatMap((key,source)=>(Array.isArray(a[key])?a[key]:[]).map(x=>[x,source]));
  const convert=v=>{const n=num(v);if(n===null)return null;if(unit.includes('mwh'))return n/1000;if(unit.includes('cent')||unit.includes('ct/'))return n/100;return n;};
  return raw.map(([x,source])=>{
    const t=Date.parse(((x&&(x.start_date??x.start??x.start_time??x.startsAt??x.datetime??x.time??x.from??x.date))??'')+'');
    let v=x&&(x.price_tax_included??x.price_incl_tax??x.price??x.value??x.price_per_kwh??x.tariff??x.amount);
    if(v&&typeof v==='object')v=v.amount??v.value;
    return {t,p:convert(v),source};
  }).filter(x=>Number.isFinite(x.t)&&x.p!==null&&x.p>-5&&x.p<5);
}
// Toekomstige blokken vanaf `now`; het lopende blok wordt ingekort. Gaten blijven gaten.
const QUARTER=900000,STEPS=[QUARTER,2*QUARTER,4*QUARTER];
// Eén prijs per tijdvak. Binnen dezelfde bron tegenstrijdig: niet raden. Tussen bronnen wint de eerste.
function uniquePrices(list){
  const byTime=new Map();
  for(const e of list){
    // Tijdstempels buiten het kwartierraster zijn geen tariefvak.
    if(e.t%QUARTER!==0)continue;
    const known=byTime.get(e.t);
    if(!known)byTime.set(e.t,{p:e.p,source:e.source,conflict:false});
    else if(known.source===e.source&&Math.abs(known.p-e.p)>0.0005)known.conflict=true;
  }
  return [...byTime].filter(([,v])=>!v.conflict).map(([t,v])=>[t,v.p]).sort((a,b)=>a[0]-b[0]);
}
// De meest voorkomende afstand per dag bepaalt de duur; een uitschieter verandert de andere vakken niet.
function dayStep(sorted){
  const counts=new Map();
  for(let i=1;i<sorted.length;i++){
    const diff=sorted[i][0]-sorted[i-1][0];
    if(STEPS.includes(diff)&&dateKey(sorted[i][0])===dateKey(sorted[i-1][0])){const day=counts.get(dateKey(sorted[i][0]))||new Map();day.set(diff,(day.get(diff)||0)+1);counts.set(dateKey(sorted[i][0]),day);}
  }
  return t=>{const day=counts.get(dateKey(t));return day?[...day].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0][0]:4*QUARTER;};
}
// Toekomstige blokken vanaf `now`; het lopende blok wordt ingekort. Gaten blijven gaten.
function priceSlots(entity,now){
  const sorted=uniquePrices(tagged(entity));
  if(sorted.length<2)return [];
  const stepAt=dayStep(sorted);
  return sorted.map(([t,p],i)=>{
    const end=Math.min(t+stepAt(t),sorted[i+1]?.[0]??Infinity),start=Math.max(t,now);
    return {start,durationMinutes:(end-start)/60000,priceEurKwh:p};
  }).filter(x=>x.durationMinutes>=1);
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
