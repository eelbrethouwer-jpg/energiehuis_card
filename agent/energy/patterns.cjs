'use strict';
// Deterministische patroonherkenning: mediaan en MAD per lokaal uur. Geen getraind model.
const {localParts,dateKey,zonedToUtc}=require('./time.cjs');
const {HOUR}=require('./history.cjs');
const DAY=86400000;
function median(values){if(!values.length)return null;const s=[...values].sort((a,b)=>a-b),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}
function quantile(values,q){if(!values.length)return null;const s=[...values].sort((a,b)=>a-b),i=(s.length-1)*q,lo=Math.floor(i);return s[lo]+(s[Math.ceil(i)]-s[lo])*(i-lo);}
function profile(history,channel,now,{days=28,map=v=>v}={}){
  const buckets=Array.from({length:24},()=>[]);
  const currentHour=Math.floor(now/HOUR)*HOUR;
  for(const row of history.hourly(channel,now-days*DAY,currentHour))buckets[localParts(row.t).hour].push(map(row.value));
  return buckets.map((values,hour)=>{const med=median(values);return {hour,n:values.length,median:med,mad:med===null?null:median(values.map(v=>Math.abs(v-med)))};});
}
// Huidig vermogen tegenover hetzelfde uur op eerdere dagen. Vraagt minstens 7 dagen.
function anomalies(history,powerW,now){
  const found=[],hour=localParts(now).hour;
  for(const channel of ['house','practice']){
    const value=powerW?.[channel];
    if(!Number.isFinite(value))continue;
    const usual=profile(history,channel,now)[hour];
    if(usual.n<7)continue;
    const threshold=usual.median+Math.max(3*1.4826*usual.mad,500);
    if(value>threshold)found.push({channel,hour,watts:value,usualWatts:usual.median,thresholdWatts:threshold,daysCompared:usual.n});
  }
  return found;
}
function solarSurplus(history,now,{days=14}={}){
  const hours=profile(history,'net',now,{days,map:v=>Math.max(0,-v)});
  const usable=hours.filter(h=>h.n>=5&&h.median>=1000);
  const kwh=usable.reduce((sum,h)=>sum+h.median/1000,0);
  return {hours:hours.map(h=>({hour:h.hour,n:h.n,surplusW:h.n>=5?h.median:null})),surplusHours:usable.map(h=>h.hour),typicalKwhPerDay:usable.length?kwh:null,daysWindow:days};
}
// Verbruik per lokale dag; alleen dagen met minstens 20 gemeten uren tellen mee.
const dayHours=key=>{const [y,m,d]=key.split('-').map(Number);return (zonedToUtc(y,m,d+1,0,0)-zonedToUtc(y,m,d,0,0))/HOUR;};
function dailyEnergy(history,channel,now,{days=28}={}){
  const byDay=new Map();
  for(const row of history.hourly(channel,now-days*DAY,now,{minQuarters:2})){
    const key=dateKey(row.t),entry=byDay.get(key)||{hours:0,kwh:0};
    entry.hours++;entry.kwh+=Math.max(0,row.value)/1000;byDay.set(key,entry);
  }
  const today=dateKey(now);
  return [...byDay].filter(([key,d])=>key<today&&d.hours>=20).sort(([a],[b])=>a.localeCompare(b)).map(([date,d])=>({date,kwh:d.kwh*Math.max(1,dayHours(date)/d.hours),measuredHours:d.hours}));
}
function practiceReport(history,now){
  const daily=dailyEnergy(history,'practice',now);
  if(!daily.length)return {quality:'insufficient_history',daily:[]};
  const avg=rows=>rows.length?rows.reduce((s,r)=>s+r.kwh,0)/rows.length:null;
  const recent=daily.slice(-7),previous=daily.slice(-14,-7);
  const night=profile(history,'practice',now,{days:14}).filter(h=>h.hour<6&&h.n>=3).map(h=>h.median);
  const recentAvg=avg(recent),previousAvg=previous.length===7?avg(previous):null;
  return {quality:daily.length>=7?'indicative':'limited',daily:daily.slice(-14),averageKwhPerDay:recentAvg,previousAverageKwhPerDay:previousAvg,changeFraction:previousAvg>0?(recentAvg-previousAvg)/previousAvg:null,nightStandbyW:night.length?median(night):null};
}
// Sluipverbruik: het lage huisverbruik tussen 00:00 en 05:00 (10e percentiel, zodat één uitschieter niet telt).
// Een nacht met laden telt niet mee; vastgehouden recorderwaarden zijn geen meting. Laden is alleen uit te sluiten
// als bij ieder gemeten huiskwartier ook de laadpaal is gemeten; anders telt de nacht evenmin mee.
const NIGHT={endHour:5,minQuarters:12,chargingW:100,riseW:35,recentDays:7,minElevated:4,baselineDays:28,minBaseline:7};
const dayKey=(today,back)=>new Date(Date.parse(today)-back*DAY).toISOString().slice(0,10);
// Datum van de laatst afgeronde nacht: vóór 05:00 loopt de nacht van vandaag nog.
const lastNight=now=>dayKey(dateKey(now),localParts(now).hour<NIGHT.endHour?1:0);
function nightLoads(history,now,{days=NIGHT.recentDays+NIGHT.baselineDays}={}){
  const from=now-(days+2)*DAY,nights=new Map(),charged=new Set(),unverified=new Set();
  const nightOf=at=>localParts(at).hour<NIGHT.endHour?dateKey(at):null;
  const charger=history.quarters('charger',from,now);
  for(const [at,q] of charger){const key=nightOf(at);if(key&&q.value>NIGHT.chargingW)charged.add(key);}
  for(const [at,watts] of history.chargerPeaks(from,now)){const key=nightOf(at);if(key&&watts>NIGHT.chargingW)charged.add(key);}
  for(const [at,q] of history.quarters('house',from,now)){
    const key=nightOf(at);
    if(!key||q.origin==='recorder_held'||q.value<0)continue;
    const load=charger.get(at);
    if(!load||load.origin==='recorder_held')unverified.add(key);
    if(!nights.has(key))nights.set(key,[]);
    nights.get(key).push(q.value);
  }
  const last=lastNight(now),first=dayKey(last,days-1);
  return [...nights].filter(([key,values])=>key>=first&&key<=last&&!charged.has(key)&&!unverified.has(key)&&values.length>=NIGHT.minQuarters)
    .sort(([a],[b])=>a.localeCompare(b)).map(([date,values])=>({date,watts:quantile(values,0.1)}));
}
// Per blok van zeven dagen de mediaan; 'risen' als minstens vier van de laatste zeven nachten duidelijk hoger liggen.
function standbyReport(history,now){
  const nights=nightLoads(history,now),last=lastNight(now);
  const between=(newest,oldest)=>nights.filter(n=>n.date<=dayKey(last,newest)&&n.date>=dayKey(last,oldest));
  const mid=rows=>median(rows.map(r=>r.watts));
  const weeks=[4,3,2,1,0].map(w=>{const rows=between(w*7,w*7+6);return {from:dayKey(last,w*7+6),to:dayKey(last,w*7),nights:rows.length,watts:mid(rows)};});
  const recent=between(0,NIGHT.recentDays-1),baseline=between(NIGHT.recentDays,NIGHT.recentDays+NIGHT.baselineDays-1);
  const base={weeks,nights:recent.length,baselineNights:baseline.length,currentW:mid(recent),baselineW:null,riseW:null};
  if(recent.length<NIGHT.minElevated||baseline.length<NIGHT.minBaseline)return {...base,status:'insufficient_data'};
  const baselineW=mid(baseline),elevated=recent.filter(n=>n.watts-baselineW>=NIGHT.riseW);
  const risen=elevated.length>=NIGHT.minElevated;
  return {...base,baselineW,status:risen?'risen':'stable',riseW:risen?base.currentW-baselineW:null,elevatedNights:elevated.length};
}
function analyzePatterns(history,powerW,now){
  return {anomalies:anomalies(history,powerW,now),solar:solarSurplus(history,now),practice:practiceReport(history,now),standby:standbyReport(history,now),houseProfile:profile(history,'house',now).map(h=>h.n>=3?h.median:null)};
}
module.exports={median,quantile,profile,anomalies,solarSurplus,dailyEnergy,practiceReport,nightLoads,standbyReport,analyzePatterns};
