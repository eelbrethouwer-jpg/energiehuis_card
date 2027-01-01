'use strict';
// Voorspellingen uit de langetermijnstatistieken van Home Assistant (uurwaarden). Eenvoudige, uitlegbare rekenregels; geen getraind model.
// Elke functie geeft null of een reden terug als er te weinig gegevens zijn.
const {localParts,dateKey,zonedToUtc}=require('../energy/time.cjs');
function median(values){if(!values.length)return null;const s=[...values].sort((a,b)=>a-b),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}
function quantile(values,q){if(!values.length)return null;const s=[...values].sort((a,b)=>a-b),i=(s.length-1)*q,lo=Math.floor(i);return s[lo]+(s[Math.ceil(i)]-s[lo])*(i-lo);}
const HOUR=3600000,DAY=24*HOUR;
const MIN_TREND_DAYS=14,MIN_EVENINGS=7;
const usable=rows=>(rows||[]).filter(r=>Number.isFinite(r.t)&&Number.isFinite(r.mean));
function daily(rows){const days=new Map();for(const r of usable(rows)){const k=dateKey(r.t);if(!days.has(k))days.set(k,[]);days.get(k).push(r);}
  return [...days.values()].filter(v=>v.length>=12).map(v=>({t:v[0].t,value:median(v.map(r=>r.mean))})).sort((a,b)=>a.t-b.t);}
// Theil-Sen: de mediaan van alle hellingen tussen dagparen. Eén uitschieter of opschoning bepaalt zo niet de lijn.
function trend(rows,limit){
  const days=daily(rows);
  if(days.length<MIN_TREND_DAYS)return {available:false,reason:`te weinig historie (${days.length} van ${MIN_TREND_DAYS} dagen)`};
  const slopes=[];for(let i=0;i<days.length;i++)for(let j=i+1;j<days.length;j++)slopes.push((days[j].value-days[i].value)/((days[j].t-days[i].t)/DAY));
  const perDay=median(slopes),rising=slopes.filter(s=>s>0).length/slopes.length,current=median(days.slice(-3).map(d=>d.value));
  const out={available:true,days:days.length,current,perDay,rising,daysToLimit:null,earliest:null,latest:null};
  // Alleen een duidelijke, aanhoudende stijging krijgt een datum; verder dan een half jaar vooruit is het gokwerk.
  if(rising<0.7||perDay*30<1||current>=limit)return out;
  const until=s=>s>0?Math.ceil((limit-current)/s):null,d=until(perDay);
  if(d!==null&&d<=180){out.daysToLimit=d;out.earliest=until(quantile(slopes,0.75));out.latest=until(quantile(slopes,0.25));}
  return out;
}
// Hoogste uurwaarde binnen hetzelfde avondvenster op eerdere dagen: normaal (mediaan) en drukke avond (90 %).
function evening(rows,startMs,hours,{evenings=14}={}){
  const list=usable(rows),p=localParts(startMs),peaks=[];
  for(let back=1;back<=evenings;back++){
    const d=new Date(Date.UTC(p.year,p.month-1,p.day-back)),from=zonedToUtc(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),p.hour,p.minute),to=from+hours*HOUR;
    const inside=list.filter(r=>r.t+HOUR>from&&r.t<to);
    if(inside.length>=hours)peaks.push(Math.max(...inside.map(r=>Number.isFinite(r.max)?r.max:r.mean)));
  }
  if(peaks.length<MIN_EVENINGS)return {available:false,reason:`te weinig avonden (${peaks.length} van ${MIN_EVENINGS})`};
  return {available:true,evenings:peaks.length,typical:median(peaks),busy:quantile(peaks,0.9)};
}
// Wijkt de waarde van nu af van hetzelfde uur op eerdere dagen?
function anomaly(rows,value,now,{margin=20,days=28}={}){
  if(!Number.isFinite(value))return null;
  const hour=localParts(now).hour,start=Math.floor(now/HOUR)*HOUR,same=usable(rows).filter(r=>r.t<start&&r.t>=now-days*DAY&&localParts(r.t).hour===hour).map(r=>r.mean);
  if(same.length<7)return null;
  const usual=median(same),spread=1.4826*median(same.map(v=>Math.abs(v-usual)));
  return value>usual+Math.max(4*spread,margin)?{value,usual,days:same.length}:null;
}
function peak(rows,q=0.95){const list=usable(rows),v=list.map(r=>Number.isFinite(r.max)?r.max:r.mean),t=list.map(r=>r.t);return v.length>=MIN_TREND_DAYS*24*0.8?{value:quantile(v,q),highest:Math.max(...v),hours:v.length,days:(Math.max(...t)-Math.min(...t))/DAY}:null;}
module.exports={trend,evening,anomaly,peak,HOUR,DAY,MIN_TREND_DAYS,MIN_EVENINGS};
