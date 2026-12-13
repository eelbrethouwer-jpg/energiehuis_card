'use strict';
// Persistente uurhistorie: per uur vier kwartiermetingen per kanaal en per lokale dag de dagtellers.
// Ontbrekende metingen blijven null; ze tellen nooit als nul.
const {writeJsonAtomic,loadState,map}=require('../core/store.cjs');
const {dateKey,localParts}=require('./time.cjs');

const HOUR=3600000,QUARTER=900000;
const CHANNELS=Object.freeze(['net','solar','charger','practice','house','price']);
const DAY_FIELDS=Object.freeze(['electricityCostToday','gasToday','waterToday']);
// Eén definitie voor huisverbruik: de ingestelde huissensor (ook gebruikt door de recorderimport),
// en alleen zonder die sensor de berekende waarde. Nooit door elkaar.
const houseValue=result=>(result.readings?.house?.quality??'not_configured')==='not_configured'?result.powerW?.house:result.powerW?.houseTemplate;
const empty=()=>({schema:1,hours:{},days:{},months:{},backfilledAt:null});
const SHAPE={hours:map(),days:map(),months:map(),backfilledAt:{empty:()=>null,valid:v=>v===null||typeof v==='string'}};
function historyFile(stateFile){return stateFile.replace(/\.json$/i,'')+'.history.json';}
class History{
  constructor(file,{retentionDays=90,clock=()=>Date.now()}={}){this.clock=clock;this.savedAt=null;this.file=file;this.retentionDays=retentionDays;this.data=file?loadState(file,{shape:SHAPE,label:'history',clock}).data:empty();this.dirty=false;}
  setQuarter(channel,at,value,{overwrite=true}={}){
    if(!CHANNELS.includes(channel)||!Number.isFinite(value)||!Number.isFinite(at))return;
    const key=new Date(Math.floor(at/HOUR)*HOUR).toISOString(),q=Math.floor((at%HOUR)/QUARTER);
    const hour=this.data.hours[key]||={};
    const cells=hour[channel]||=[null,null,null,null];
    if(cells[q]!==null&&!overwrite)return;
    const rounded=Math.round(value*10000)/10000;
    if(cells[q]!==rounded){cells[q]=rounded;this.dirty=true;}
  }
  // Sample = resultaat van analyze(). Alleen waarden met kwaliteit 'measured' bereiken deze velden.
  record(result){
    const at=Date.parse(result.at),power=result.powerW||{};
    for(const channel of ['net','solar','charger','practice'])this.setQuarter(channel,at,power[channel]);
    this.setQuarter('house',at,houseValue(result));
    this.setQuarter('price',at,result.readings?.price?.value);
    const day=this.data.days[dateKey(at)]||={};
    for(const field of DAY_FIELDS){
      const value=result.readings?.[field]?.value;
      if(Number.isFinite(value)&&value>=0&&(day[field]===undefined||value>=day[field])){day[field]=value;day[field+'Hour']=localParts(at).hour;this.dirty=true;}
    }
    const month=this.data.months[dateKey(at).slice(0,7)]||={};
    for(const field of ['electricityMonth','gasMonth']){
      const value=result.costs?.[field];
      if(Number.isFinite(value)){month[field]=value;this.dirty=true;}
    }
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
