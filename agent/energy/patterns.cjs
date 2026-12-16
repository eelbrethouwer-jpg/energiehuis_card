'use strict';
// Deterministische patroonherkenning: mediaan en MAD per lokaal uur. Geen getraind model.
const {localParts,dateKey,zonedToUtc}=require('./time.cjs');
const {HOUR}=require('./history.cjs');
const {standbyReport}=require('./standby.cjs');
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
function analyzePatterns(history,powerW,now,options={}){
  const prices=history.hourly('price',now-14*DAY,Math.floor(now/HOUR)*HOUR).map(r=>r.value).filter(Number.isFinite);
  const measuredPrice=prices.length>=48?median(prices):null;   // alleen een gemeten gemiddelde, nooit een aangenomen tarief
  return {standby:standbyReport(history,now,{priceEurKwh:measuredPrice,...(options.standby||{})}),anomalies:anomalies(history,powerW,now),solar:solarSurplus(history,now),practice:practiceReport(history,now),houseProfile:profile(history,'house',now).map(h=>h.n>=3?h.median:null)};
}
module.exports={median,quantile,profile,anomalies,solarSurplus,dailyEnergy,practiceReport,analyzePatterns};
