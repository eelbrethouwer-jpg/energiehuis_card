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
// Telt de ingestelde huissensor de praktijkruimte mee? Vergelijkt de huissensor met de som van net, zon en laadpaal, met en zonder praktijk.
// null = niet vast te stellen (te weinig uren met alle metingen en een merkbaar praktijkverbruik).
function practiceInHouse(history,now,{days=28}={}){
  const at=channel=>new Map(history.hourly(channel,now-days*DAY,now).map(r=>[r.t,r.value])),[house,net,solar,charger,practice]=['house','net','solar','charger','practice'].map(at),with_=[],without=[];
  for(const [t,p] of practice){
    if(p<200||![house,net,solar,charger].every(m=>m.has(t)))continue;
    const total=net.get(t)+solar.get(t)-charger.get(t);with_.push(Math.abs(house.get(t)-total));without.push(Math.abs(house.get(t)-(total-p)));
  }
  return with_.length<6?null:median(with_)<=median(without);
}
// Huidig vermogen tegenover hetzelfde uur op eerdere dagen. Vraagt minstens 7 dagen.
// De praktijkruimte wordt van het huis afgetrokken, tenzij vaststaat dat de huissensor haar niet meetelt. Zo krijgt het huis nooit de schuld van de praktijk.
function anomalies(history,powerW,now){
  const found=[],hour=localParts(now).hour;
  const judge=(channel,value,rows,extra={})=>{
    const values=rows.filter(r=>localParts(r.t).hour===hour).map(r=>r.value);if(values.length<7)return false;
    const usual=median(values),threshold=usual+Math.max(3*1.4826*median(values.map(v=>Math.abs(v-usual))),500);
    if(value>threshold)found.push({channel,hour,watts:value,usualWatts:usual,thresholdWatts:threshold,daysCompared:values.length,...extra});
    return true;
  };
  const past=channel=>history.hourly(channel,now-28*DAY,Math.floor(now/HOUR)*HOUR),house=powerW?.house,practice=powerW?.practice;
  if(Number.isFinite(house)){
    const houseRows=past('house'),practiceRows=new Map(past('practice').map(r=>[r.t,r.value]));
    if(practiceInHouse(history,now)===false)judge('house',house,houseRows);
    else if(Number.isFinite(practice)){
      const own=houseRows.filter(r=>practiceRows.has(r.t)).map(r=>({t:r.t,value:Math.max(0,r.value-practiceRows.get(r.t))}));
      // Nog te weinig uren met beide metingen: vergelijken met huis plus praktijk. Dat kan een melding missen, maar geeft geen onterechte.
      if(!judge('house',house-practice,own,{practice:'excluded'}))judge('house',house-practice,houseRows,{practice:'excluded'});
    }
    // Praktijk wel ingesteld maar nu onbekend: niet te zeggen wie het verbruikt, dus geen melding. Nooit gemeten: melden als totaal.
    else if(!practiceRows.size)judge('house',house,houseRows,{practice:'unknown'});
  }
  if(Number.isFinite(practice))judge('practice',practice,past('practice'));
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
function analyzePatterns(history,powerW,now){
  return {anomalies:anomalies(history,powerW,now),solar:solarSurplus(history,now),practice:practiceReport(history,now),houseProfile:profile(history,'house',now).map(h=>h.n>=3?h.median:null)};
}
module.exports={median,quantile,profile,practiceInHouse,anomalies,solarSurplus,dailyEnergy,practiceReport,analyzePatterns};
