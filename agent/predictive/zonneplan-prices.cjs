'use strict';
// Leest de prijsvooruitzichten van de Zonneplan-prijssensor zoals de Energiehuis-KAART dat doet (ehForecast/ehPriceValue/ehCurrentPrice in src/legacy/00-foundation.js):
//  * lijst in attributen.forecast (of prices/data/raw_today/raw_tomorrow); tijd in start_date|start|start_time|startsAt|datetime|time|from|date;
//  * prijs in price_tax_included|price_incl_tax|electricity_price|price|value|price_per_kwh|tariff|amount; een waarde met |n| > 10 is in 1e-7 euro/kWh (Zonneplan) en wordt door 1e7 gedeeld;
//  * eenheid MWh of cent wordt omgerekend; tijdstippen met Z/offset zijn absoluut, tijdstippen zonder zone gelden als Nederlandse tijd.
// Doel: nooit meer "sensor actueel maar geen prijzen" zonder reden. Elke afwijzing wordt geteld en uitgelegd (diagnostics). Er worden geen prijzen verzonnen of aangevuld.
const {zonedToUtc}=require('../energy/time.cjs');
const LISTS=['forecast','prices','data','raw_today','raw_tomorrow'];
const TIME_KEYS=['start_date','start','start_time','startsAt','datetime','time','from','date'];
const PRICE_KEYS=['price_tax_included','price_incl_tax','electricity_price','price','value','price_per_kwh','tariff','amount'];
const MIN=60000,QUARTER=15*MIN,STEPS=[15*MIN,30*MIN,60*MIN];
const num=v=>{if(typeof v==='number')return Number.isFinite(v)?v:null;if(typeof v==='string'&&v.trim()!==''){const n=Number(v.trim().replace(',','.'));return Number.isFinite(n)?n:null;}return null;};
function parseTime(v){
  if(typeof v==='number')return Number.isFinite(v)?(v>1e11?v:v*1000):null;
  if(typeof v!=='string'||!v.trim())return null;
  const s=v.trim();
  if(/(Z|[+-]\d{2}:?\d{2})$/i.test(s)){const t=Date.parse(s);return Number.isFinite(t)?t:null;}
  const m=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(s);            // zonder zone: Nederlandse klok (de kaart gebruikt de lokale tijd van de browser)
  if(m)return zonedToUtc(+m[1],+m[2],+m[3],+m[4],+m[5]);
  const t=Date.parse(s);return Number.isFinite(t)?t:null;
}
function pickPrice(x){
  let v=x&&typeof x==='object'?undefined:x;
  if(x&&typeof x==='object')for(const k of PRICE_KEYS)if(x[k]!==undefined&&x[k]!==null){v=x[k];break;}
  if(v&&typeof v==='object')v=v.amount??v.value;
  return num(v);
}
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[Math.floor(s.length/2)]:null;};
// entity: HA-toestand van de prijssensor. Resultaat: {slots,problems,diagnostics}. problems = lijst codes met uitleg (Nederlands) als er geen bruikbare prijzen zijn.
function parseTariffs(entity,now,{maxPriceEur=5}={}){
  const d={entityFound:!!entity,state:entity?String(entity.state):null,unit:entity?.attributes?.unit_of_measurement??null,attributeKeys:entity?Object.keys(entity.attributes||{}).sort():[],lists:{},items:0,parsed:0,rejected:{no_time:0,no_price:0,out_of_range:0,conflict:0,past:0},scale:{plain:0,e7:0,mwh:0,cent:0},timeZoneAssumed:0,stepMinutes:null,firstStart:null,lastEnd:null,sample:[]};
  const problems=[],add=(code,uitleg)=>problems.push({code,uitleg});
  if(!entity){add('entity_missing','De prijssensor is niet gevonden in Home Assistant (controleer entities_json → price).');return {slots:[],problems,diagnostics:d};}
  const a=entity.attributes||{},unit=String(a.unit_of_measurement||'').toLowerCase();
  const raw=[];
  for(const k of LISTS)if(Array.isArray(a[k])){d.lists[k]=a[k].length;for(const x of a[k])raw.push(x);}else if(a[k]!==undefined)d.lists[k]='geen lijst';
  d.items=raw.length;
  if(!Object.keys(d.lists).length)add('no_forecast_attribute',`De sensor heeft geen prijslijst in de attributen (verwacht: ${LISTS.join(', ')}). Aanwezige attributen: ${d.attributeKeys.join(', ')||'geen'}.`);
  else if(!raw.length)add('forecast_empty','De prijslijst van de sensor is leeg (nog geen toekomstige prijzen gepubliceerd).');
  d.sample=raw.slice(0,2).map(x=>x&&typeof x==='object'?Object.fromEntries(Object.entries(x).slice(0,8).map(([k,v])=>[k,typeof v==='object'?'{…}':String(v).slice(0,40)])):String(x).slice(0,40));
  const byStart=new Map();
  for(const x of raw){
    const tv=x&&typeof x==='object'?TIME_KEYS.map(k=>x[k]).find(v=>v!==undefined&&v!==null):undefined;
    const t=parseTime(tv);if(t===null){d.rejected.no_time++;continue;}
    if(typeof tv==='string'&&!/(Z|[+-]\d{2}:?\d{2})$/i.test(tv.trim()))d.timeZoneAssumed++;
    let p=pickPrice(x);if(p===null){d.rejected.no_price++;continue;}
    let kind='plain';
    if(unit.includes('mwh')){p/=1000;kind='mwh';}else if(unit.includes('cent')||unit.includes('ct/')){p/=100;kind='cent';}else if(Math.abs(p)>10){p/=1e7;kind='e7';}
    if(!(p>-maxPriceEur&&p<maxPriceEur)){d.rejected.out_of_range++;continue;}
    const known=byStart.get(t);
    if(known){if(Math.abs(known.p-p)>0.0005)known.conflict=true;continue;}
    byStart.set(t,{t,p,kind,conflict:false});d.scale[kind]++;
  }
  const rows=[...byStart.values()].filter(r=>{if(r.conflict){d.rejected.conflict++;return false;}return true;}).sort((x,y)=>x.t-y.t);
  d.parsed=rows.length;
  if(raw.length&&!rows.length)add('no_parsable_items',`Geen enkel item van de prijslijst is bruikbaar: ${d.rejected.no_time} zonder tijd, ${d.rejected.no_price} zonder prijs, ${d.rejected.out_of_range} buiten het aannemelijke bereik. Voorbeeld: ${JSON.stringify(d.sample[0]||null).slice(0,160)}`);
  // Duur van een tariefvak: afstand tot het volgende item (15, 30 of 60 minuten); het laatste vak krijgt de meest voorkomende afstand. Gaten blijven gaten.
  const steps=[];for(let i=1;i<rows.length;i++){const s=rows[i].t-rows[i-1].t;if(STEPS.includes(s))steps.push(s);}
  const common=median(steps)??(rows.length===1?null:null);d.stepMinutes=common?common/MIN:null;
  const slots=[];
  rows.forEach((r,i)=>{
    const next=rows[i+1],gap=next?next.t-r.t:null;
    const dur=gap!==null&&STEPS.includes(gap)?gap:(gap!==null?(STEPS.includes(common)?Math.min(common,gap):null):common);
    if(dur===null||dur===undefined)return;                                   // niet te bepalen: geen gokje
    const start=Math.max(r.t,now),end=r.t+dur;if(end<=now){d.rejected.past++;return;}
    if(end-start>=MIN)slots.push({start,durationMinutes:(end-start)/MIN,priceEurKwh:r.p,kind:'known'});
  });
  if(rows.length===1&&!slots.length)add('single_item_no_step','Slechts één prijs zonder volgend tijdstip: de duur van het tariefvak is niet vast te stellen.');
  if(rows.length&&!slots.length&&rows.length>1)add('all_in_past','Alle prijzen in de lijst liggen in het verleden; er zijn geen toekomstige prijzen gepubliceerd.');
  if(slots.length){d.firstStart=new Date(slots[0].start).toISOString();d.lastEnd=new Date(slots.at(-1).start+slots.at(-1).durationMinutes*MIN).toISOString();}
  if(d.timeZoneAssumed)d.note=`${d.timeZoneAssumed} tijdstip(pen) zonder tijdzone zijn als Nederlandse tijd gelezen.`;
  return {slots,problems,diagnostics:d};
}
// Huidige tariefwaarde uit de state (zelfde regels als de kaart); null als onleesbaar.
function currentPrice(entity){
  if(!entity)return null;const u=String(entity.attributes?.unit_of_measurement||'').toLowerCase(),n=num(entity.state);if(n===null)return null;
  if(u.includes('mwh'))return n/1000;if(u.includes('cent')||u.includes('ct/'))return n/100;return Math.abs(n)>10?n/1e7:n;
}
module.exports={parseTariffs,currentPrice,parseTime};
