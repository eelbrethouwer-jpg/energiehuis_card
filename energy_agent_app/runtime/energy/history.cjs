'use strict';
// Persistente uurhistorie: per uur vier kwartiermetingen per kanaal en per lokale dag de dagtellers.
// Ontbrekende metingen blijven null; ze tellen nooit als nul.
const {writeJsonAtomic,loadState,map}=require('../core/store.cjs');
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
const SHAPE={hours:map(),days:map(),months:map(),backfilledAt:{empty:()=>null,valid:v=>v===null||typeof v==='string'}};
function historyFile(stateFile){return stateFile.replace(/\.json$/i,'')+'.history.json';}
class History{
  constructor(file,{retentionDays=90,clock=()=>Date.now()}={}){this.clock=clock;this.savedAt=null;this.file=file;this.retentionDays=retentionDays;this.data=file?loadState(file,{shape:SHAPE,label:'history',clock}).data:empty();this.dirty=false;}
  setQuarter(channel,at,value,{overwrite=true,origin=null}={}){
    if(!CHANNELS.includes(channel)||!Number.isFinite(value)||!Number.isFinite(at))return;
    const key=new Date(Math.floor(at/HOUR)*HOUR).toISOString(),q=Math.floor((at%HOUR)/QUARTER);
    const hour=this.data.hours[key]||={};
    const cells=hour[channel]||=[null,null,null,null];
    if(channel==='charger')this.notePeak(at,value);
    if(cells[q]!==null&&!overwrite)return;
    const rounded=Math.round(value*10000)/10000;
    if(cells[q]!==rounded){cells[q]=rounded;this.dirty=true;}
    // Herkomst alleen voor niet-live waarden; een live meting wist die markering weer.
    if(origin){((hour.origin||={})[channel]||=[null,null,null,null])[q]=origin;this.dirty=true;}
    else if(hour.origin?.[channel]?.[q])hour.origin[channel][q]=null;
  }
  // De kwartierwaarde is alleen de laatste meting. Voor de laadpaal blijft ook het hoogst waargenomen vermogen bewaard,
  // zodat een laadsessie die binnen een kwartier stopt zichtbaar blijft.
  notePeak(at,value){
    if(!Number.isFinite(at)||!Number.isFinite(value)||value<=0)return;
    const hour=this.data.hours[new Date(Math.floor(at/HOUR)*HOUR).toISOString()]||={},q=Math.floor((at%HOUR)/QUARTER);
    const peaks=hour.chargerPeak||=[null,null,null,null];
    if(peaks[q]===null||value>peaks[q]){peaks[q]=value;this.dirty=true;}
  }
  // Een gemeten laadvermogen geldt tot de volgende meting: elk kwartier dat het interval raakt telt mee, ook over middernacht.
  notePeakSpan(from,to,value){
    if(!Number.isFinite(from)||!Number.isFinite(to))return;
    for(let t=Math.floor(from/QUARTER)*QUARTER;t<to;t+=QUARTER)this.notePeak(t,value);
  }
  chargerPeak(from,to){
    let peak=0;
    for(let t=Math.floor(from/HOUR)*HOUR;t<to;t+=HOUR){
      (this.data.hours[new Date(t).toISOString()]?.chargerPeak||[]).forEach((value,q)=>{const at=t+q*QUARTER;if(value>peak&&at+QUARTER>from&&at<to)peak=value;});
    }
    return peak;
  }
  // Sample = resultaat van analyze(). Alleen waarden met kwaliteit 'measured' bereiken deze velden.
  record(result){
    const at=Date.parse(result.at),power=result.powerW||{};
    for(const channel of ['net','solar','charger','practice'])this.setQuarter(channel,at,power[channel]);
    // Tussen twee metingen is niet bekend wanneer het laden stopte. Tot de volgende meting (hooguit een uur) telt het als laden.
    const last=this.lastCharger;
    if(last&&at>last.at&&at-last.at<=HOUR)this.notePeakSpan(last.at,at,last.value);
    this.lastCharger=Number.isFinite(power.charger)?{at,value:power.charger}:null;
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
  hourly(channel,from,to,{minQuarters=1}={}){
    const out=[];
    for(const [key,hour] of Object.entries(this.data.hours)){
      const t=Date.parse(key);
      if(t<from||t>=to)continue;
      const values=(hour[channel]||[]).filter(v=>v!==null);
      if(values.length>=minQuarters)out.push({t,value:values.reduce((a,b)=>a+b,0)/values.length,quarters:values.length});
    }
    return out.sort((a,b)=>a.t-b.t);
  }
  // Losse kwartierwaarden met herkomst, sleutel = begin van het kwartier. Ontbrekend blijft afwezig.
  quarters(channel,from,to){
    const out=new Map();
    for(let t=Math.floor(from/HOUR)*HOUR;t<to;t+=HOUR){
      const hour=this.data.hours[new Date(t).toISOString()];
      (hour?.[channel]||[]).forEach((value,q)=>{const at=t+q*QUARTER;if(value!==null&&at+QUARTER>from&&at<to)out.set(at,{value,origin:hour.origin?.[channel]?.[q]||null});});
    }
    return out;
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
