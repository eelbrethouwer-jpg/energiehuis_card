'use strict';
// Persistente uurhistorie: per uur vier kwartiermetingen per kanaal en per lokale dag de dagtellers.
// Ontbrekende metingen blijven null; ze tellen nooit als nul.
const {writeJsonAtomic,loadState,isObject}=require('../core/store.cjs');
const {dateKey,localParts}=require('./time.cjs');

const HOUR=3600000,QUARTER=900000;
const CHANNELS=Object.freeze(['net','solar','charger','practice','house','price']);
// Kosten mogen dalen en negatief zijn; meterstanden (gas, water) niet.
const DAY_FIELDS=Object.freeze(['electricityCostToday','gasToday','waterToday']);
const COUNTERS=new Set(['gasToday','waterToday']);
// Een late nulstelling van een meter wordt in de eerste uren van de dag geaccepteerd.
const RESET_HOURS=2;
// Eén definitie voor huisverbruik: de ingestelde huissensor (ook gebruikt door de recorderimport),
// en alleen zonder die sensor de berekende waarde. Nooit door elkaar.
const houseValue=result=>(result.readings?.house?.quality??'not_configured')==='not_configured'?result.powerW?.house:result.powerW?.houseTemplate;
const empty=()=>({schema:1,hours:{},days:{},months:{},backfilledAt:null});
// Geneste inhoud wordt per onderdeel gecontroleerd: wat niet klopt valt weg, de rest blijft. Het origineel wordt
// door loadState bewaard.
const isStamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const cell=v=>v===null||Number.isFinite(v),label=v=>v===null||typeof v==='string';
const quarters=(v,item)=>Array.isArray(v)&&v.length===4&&v.every(item);
const sanitizeHour=hour=>{
  if(!isObject(hour))return null;
  const out={};
  for(const channel of CHANNELS)if(quarters(hour[channel],cell))out[channel]=hour[channel];
  const origin=isObject(hour.origin)?Object.fromEntries(Object.entries(hour.origin).filter(([k,v])=>CHANNELS.includes(k)&&quarters(v,label))):{};
  // Zonder leesbare herkomst is niet vast te stellen of een waarde gemeten is; dan telt het kanaal niet mee.
  if(hour.origin!==undefined)for(const channel of Object.keys(isObject(hour.origin)?hour.origin:out))if(!origin[channel])delete out[channel];
  if(Object.keys(origin).length)out.origin=origin;
  return out;
};
const sanitizeTotals=(entry,fields)=>{
  if(!isObject(entry))return null;
  const out={};
  // Oudere versies schreven niet altijd een tijdstip of uur; aanwezige waarden moeten wel kloppen.
  for(const field of fields){
    if(!Number.isFinite(entry[field]))continue;
    out[field]=entry[field];
    if(isStamp(entry[field+'At']))out[field+'At']=entry[field+'At'];
    if(Number.isInteger(entry[field+'Hour']))out[field+'Hour']=entry[field+'Hour'];
  }
  return out;
};
const records=(keyOk,sanitize)=>({empty:()=>({}),
  valid:v=>isObject(v)&&Object.entries(v).every(([k,x])=>keyOk(k)&&JSON.stringify(sanitize(x))!==undefined&&same(sanitize(x),x)),
  keep:v=>isObject(v)?Object.fromEntries(Object.entries(v).flatMap(([k,x])=>{const clean=keyOk(k)?sanitize(x):null;return clean?[[k,clean]]:[];})):{}});
// Gelijk ongeacht de volgorde van de velden.
const same=(a,b)=>a===b||(a!==null&&b!==null&&typeof a==='object'&&typeof b==='object'&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>same(a[k],b[k])));
const realDay=k=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(k);if(!m)return false;const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3];};
const SHAPE={hours:records(isStamp,sanitizeHour),days:records(k=>realDay(k),d=>sanitizeTotals(d,DAY_FIELDS)),
  months:records(k=>/^\d{4}-(0[1-9]|1[0-2])$/.test(k),m=>sanitizeTotals(m,['electricityMonth','gasMonth'])),backfilledAt:{empty:()=>null,valid:v=>v===null||isStamp(v)}};
function historyFile(stateFile){return stateFile.replace(/\.json$/i,'')+'.history.json';}
class History{
  constructor(file,{retentionDays=90,clock=()=>Date.now()}={}){this.clock=clock;this.savedAt=null;this.file=file;this.retentionDays=retentionDays;this.data=file?loadState(file,{shape:SHAPE,label:'history',clock}).data:empty();this.dirty=false;}
  setQuarter(channel,at,value,{overwrite=true,origin=null}={}){
    if(!CHANNELS.includes(channel)||!Number.isFinite(value)||!Number.isFinite(at))return;
    const key=new Date(Math.floor(at/HOUR)*HOUR).toISOString(),q=Math.floor((at%HOUR)/QUARTER);
    const hour=this.data.hours[key]||={};
    const cells=hour[channel]||=[null,null,null,null];
    if(cells[q]!==null&&!overwrite)return;
    const rounded=Math.round(value*10000)/10000;
    if(cells[q]!==rounded){cells[q]=rounded;this.dirty=true;}
    // Herkomst alleen voor niet-live waarden; een live meting wist die markering weer.
    if(origin){((hour.origin||={})[channel]||=[null,null,null,null])[q]=origin;this.dirty=true;}
    else if(hour.origin?.[channel]?.[q])hour.origin[channel][q]=null;
  }
  // Sample = resultaat van analyze(). Alleen waarden met kwaliteit 'measured' bereiken deze velden.
  record(result){
    const at=Date.parse(result.at),power=result.powerW||{};
    for(const channel of ['net','solar','charger','practice'])this.setQuarter(channel,at,power[channel]);
    this.setQuarter('house',at,houseValue(result));
    this.setQuarter('price',at,result.readings?.price?.value);
    for(const field of DAY_FIELDS){
      const value=result.readings?.[field]?.value;
      if(Number.isFinite(value))this.#latest(field,value,Date.parse(result.readings[field].measuredAt||result.at));
    }
    for(const [field,source] of [['electricityMonth','electricityCostMonth'],['gasMonth','gasCostMonth']]){
      const value=result.costs?.[field];
      if(!Number.isFinite(value))continue;
      const measured=Date.parse(result.readings?.[source]?.measuredAt||result.at);
      const month=this.data.months[dateKey(measured).slice(0,7)]||={};
      if(month[field+'At']&&Date.parse(month[field+'At'])>measured)continue;
      month[field]=value;month[field+'At']=new Date(measured).toISOString();this.dirty=true;
    }
  }
  // De laatst gemeten stand van de dag van de meting wint; een oudere meting overschrijft nooit een nieuwere.
  #latest(field,value,measured){
    const counter=COUNTERS.has(field);
    if(counter&&value<0)return;
    const day=this.data.days[dateKey(measured)]||={};
    if(day[field+'At']&&Date.parse(day[field+'At'])>measured)return;
    const hour=localParts(measured).hour;
    if(counter&&value<day[field]&&hour>=RESET_HOURS)return;
    day[field]=value;day[field+'Hour']=hour;day[field+'At']=new Date(measured).toISOString();this.dirty=true;
  }
  // Uurwaarden: gemiddelde van minstens `minQuarters` gemeten kwartieren.
  // Aangehouden recorderwaarden zijn schattingen en tellen niet als meting; een prijs die gelijk blijft wel.
  hourly(channel,from,to,{minQuarters=1,includeHeld=channel==='price'}={}){
    const out=[];
    for(const [key,hour] of Object.entries(this.data.hours)){
      const t=Date.parse(key);
      if(t<from||t>=to)continue;
      const origin=hour.origin?.[channel];
      const values=(hour[channel]||[]).filter((v,q)=>v!==null&&(includeHeld||origin?.[q]!=='recorder_held'));
      if(values.length>=minQuarters)out.push({t,value:values.reduce((a,b)=>a+b,0)/values.length,quarters:values.length});
    }
    return out.sort((a,b)=>a.t-b.t);
  }
  completeDays(field,before,count){
    return Object.entries(this.data.days).filter(([key,day])=>key<dateKey(before)&&Number.isFinite(day[field])&&day[field+'Hour']>=23).sort(([a],[b])=>a.localeCompare(b)).slice(-count).map(([key,day])=>({date:key,value:day[field]}));
  }
  prune(now){
    const limit=now-this.retentionDays*86400000;
    for(const key of Object.keys(this.data.hours))if(Date.parse(key)<limit){delete this.data.hours[key];this.dirty=true;}
    for(const key of Object.keys(this.data.days))if(key<dateKey(limit)){delete this.data.days[key];this.dirty=true;}
    for(const key of Object.keys(this.data.months).sort().slice(0,-24)){delete this.data.months[key];this.dirty=true;}
  }
  // minIntervalMs beperkt schrijfslijtage op de HA-host; stoppen en backfill slaan altijd op.
  save({minIntervalMs=0}={}){
    if(!this.file||!this.dirty||(this.savedAt!==null&&this.clock()-this.savedAt<minIntervalMs))return;
    writeJsonAtomic(this.file,this.data);this.dirty=false;this.savedAt=this.clock();
  }
}
module.exports={History,houseValue,historyFile,CHANNELS,HOUR,QUARTER};
