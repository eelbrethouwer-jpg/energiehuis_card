'use strict';
// Maandprognose uit gemeten maandstand plus gebruikelijke dagkosten. Ontbrekend gas maakt de uitkomst
// een ondergrens en nooit een "op koers".
const {quantile,median}=require('./patterns.cjs');
const {localParts,dateKey,zonedToUtc}=require('./time.cjs');
const DAY=86400000;
// Onder deze verstreken tijd zegt een maandstand gas niets over de hele maand.
const MIN_GAS_DAYS=3;
// Leren van dagfouten: elke dag wordt nagerekend met alleen de dagen ervoor. Het weekdagpatroon telt pas
// mee na genoeg vergelijkbare dagen en alleen als de gemiddelde fout daarmee aantoonbaar kleiner was.
const BASE_DAYS=14,MIN_BASE_DAYS=7,WEEKDAY_SAMPLES=4,MIN_WEEKDAY_SAMPLES=3;
const COMPARE_DAYS=28,MIN_COMPARE_DAYS=14,MIN_GAIN=0.05,SHOWN_DAYS=7;

const weekday=date=>new Date(date+'T00:00:00Z').getUTCDay();
const mean=values=>values.length?values.reduce((s,x)=>s+x,0)/values.length:null;
function weekdayMedian(rows,day){
  const same=rows.filter(r=>weekday(r.date)===day).slice(-WEEKDAY_SAMPLES).map(r=>r.value);
  return same.length>=MIN_WEEKDAY_SAMPLES?median(same):null;
}
// rows: volledige dagen, oudste eerst. Geen eigen opslag: de dagfouten volgen uit de historie.
function learnDaily(rows){
  const scored=[];
  rows.forEach((row,i)=>{
    const before=rows.slice(0,i);
    if(before.length<MIN_BASE_DAYS)return;
    scored.push({date:row.date,actual:row.value,base:median(before.slice(-BASE_DAYS).map(x=>x.value)),weekday:weekdayMedian(before,weekday(row.date))});
  });
  // Beide methoden over precies dezelfde dagen vergelijken.
  const compared=scored.filter(x=>x.weekday!==null).slice(-COMPARE_DAYS);
  const mae=(list,key)=>mean(list.map(x=>Math.abs(x.actual-x[key])));
  const baseMae=mae(compared,'base'),weekdayMae=mae(compared,'weekday');
  const learned=compared.length>=MIN_COMPARE_DAYS&&baseMae>0&&weekdayMae<=baseMae*(1-MIN_GAIN);
  const method=learned?'weekday':'base';
  const used=scored.slice(-COMPARE_DAYS).map(x=>({date:x.date,predictedEur:x[method]??x.base,actualEur:x.actual}));
  return {method,comparedDays:compared.length,minCompareDays:MIN_COMPARE_DAYS,baseMaeEur:baseMae,weekdayMaeEur:weekdayMae,
    evaluatedDays:used.length,meanAbsErrorEur:mean(used.map(x=>Math.abs(x.actualEur-x.predictedEur))),meanErrorEur:mean(used.map(x=>x.actualEur-x.predictedEur)),
    days:used.slice(-SHOWN_DAYS).map(x=>({...x,errorEur:x.actualEur-x.predictedEur}))};
}
// Verwachte stroomkosten voor de rest van de maand volgens het weekdagpatroon; een weekdag met te weinig metingen krijgt de gewone dagmediaan.
function weekdayRemainder(rows,now,fallback){
  const p=localParts(now),today=dateKey(now),{days,remaining}=monthInfo(now);
  const todayLeft=remaining-(days-p.day);
  let total=0;
  for(let day=p.day;day<=days;day++){
    const date=today.slice(0,8)+String(day).padStart(2,'0');
    total+=(weekdayMedian(rows,weekday(date))??fallback)*(day===p.day?todayLeft:1);
  }
  return total;
}

function monthInfo(now){
  const p=localParts(now),days=new Date(Date.UTC(p.year,p.month,0)).getUTCDate();
  const start=zonedToUtc(p.year,p.month,p.day,0,0),next=zonedToUtc(p.year,p.month,p.day+1,0,0);
  const todayFraction=Math.min(1,Math.max(0,(now-start)/(next-start)));
  return {day:p.day,days,elapsed:p.day-1+todayFraction,remaining:days-p.day+1-todayFraction};
}
function goalStatus(low,high,target,complete){
  if(low>target)return 'over_target';
  if(!complete)return 'unknown';
  return high<=target?'on_track':'at_risk';
}
function historyForecast({history,costs,now,target,fixedMonthly=0,fixedIncluded=false}){
  const rows=history.completeDays('electricityCostToday',now,Infinity),learning=learnDaily(rows);
  const measured=costs?.electricityMonth;
  if(!Number.isFinite(measured))return {quality:'insufficient_data',status:'unknown',targetEur:target,learning};
  const daily=rows.slice(-BASE_DAYS).map(x=>x.value);
  if(daily.length<MIN_BASE_DAYS)return {quality:'insufficient_history',status:'unknown',targetEur:target,daysAvailable:daily.length,learning};
  const {days,elapsed,remaining}=monthInfo(now);
  const gas=Number.isFinite(costs.gasMonth)?costs.gasMonth:null;
  const gasUsable=gas!==null&&elapsed>=MIN_GAS_DAYS;
  // Gas heeft alleen een maandstand; die schaalt met de werkelijk verstreken tijd.
  const gasTotal=gas===null?0:gasUsable?gas*days/elapsed:gas;
  // Staan de vaste kosten al in de sensoren, dan niet nog eens optellen.
  const fixed=fixedIncluded?0:fixedMonthly;
  const total=q=>measured+q*remaining+gasTotal+fixed;
  let low=total(quantile(daily,0.25)),mid=total(median(daily)),high=total(quantile(daily,0.75));
  const learned=learning.method==='weekday';
  if(learned){
    // De bandbreedte schuift mee met de verbeterde verwachting; de spreiding blijft gelijk.
    const shift=weekdayRemainder(rows,now,median(daily))-median(daily)*remaining;
    low+=shift;mid+=shift;high+=shift;
  }
  const complete=gasUsable;
  const components=['electricity',...(gas===null?[]:['gas']),...(fixed>0||fixedIncluded?['fixed']:[])];
  return {quality:complete?'indicative':'lower_bound',basis:learned?'measured_month_plus_weekday_median':'measured_month_plus_daily_median',period:'month',daysAvailable:daily.length,monthlyForecast:mid,rangeEur:[low,high],targetEur:target,headroomEur:target-mid,status:goalStatus(low,high,target,complete),
    components,missing:complete?[]:['gas'],fixedEur:fixed,learning,
    limitations:['Maandkosten; geen jaarverwachting en geen termijnbedrag.','Geen correctie voor seizoen of weer.',learned?'Stroom volgt het weekdagpatroon van de laatste weken.':'Gebaseerd op de laatste 14 volledige dagen.']};
}
// Eerste prognose per maand bewaren en na afloop vergelijken met dezelfde kostendelen uit een volledige maandstand.
function trackAccuracy(memory,forecast,history,now,monthKey){
  memory.forecasts||={};
  if(forecast.monthlyForecast!=null&&!memory.forecasts[monthKey]&&localParts(now).day<=20)memory.forecasts[monthKey]={madeAt:new Date(now).toISOString(),forecastEur:forecast.monthlyForecast,complete:forecast.quality==='indicative',components:forecast.components,fixedEur:forecast.fixedEur,rangeEur:Array.isArray(forecast.rangeEur)?[...forecast.rangeEur]:null};
  for(const [key,entry] of Object.entries(memory.forecasts)){
    const month=history.data.months[key];
    if(key>=monthKey||entry.actualEur!==undefined||!month)continue;
    // Zonder vastgelegde kostendelen of zonder gas in de voorspelling is er niets gelijkwaardigs te vergelijken.
    if(!entry.components||!entry.complete){entry.realisation='not_comparable';continue;}
    const complete=field=>Number.isFinite(month[field])&&endOfMonth(month[field+'At'],key);
    if(!complete('electricityMonth')||(entry.components.includes('gas')&&!complete('gasMonth'))){entry.realisation='partial';continue;}
    entry.actualEur=month.electricityMonth+(entry.components.includes('gas')?month.gasMonth:0)+(entry.fixedEur||0);
    entry.realisation='complete';
    const error=entry.forecastEur-entry.actualEur;
    entry.errorEur=error;
    entry.absoluteErrorEur=Math.abs(error);
    entry.errorPercent=entry.actualEur>0?100*error/entry.actualEur:null;
    const range=entry.rangeEur;
    entry.withinRange=Array.isArray(range)&&range.length===2&&range.every(Number.isFinite)&&range[0]<=range[1]
      ?entry.actualEur>=range[0]&&entry.actualEur<=range[1]:null;
  }
  for(const key of Object.keys(memory.forecasts).sort().slice(0,-24))delete memory.forecasts[key];
  return Object.entries(memory.forecasts).map(([month,e])=>({month,...e}));
}
// De laatste stand moet uit het laatste uur van de maand komen.
function endOfMonth(stamp,key){
  const t=Date.parse(stamp||'');
  return Number.isFinite(t)&&dateKey(t).startsWith(key)&&!dateKey(t+3600000).startsWith(key);
}
module.exports={historyForecast,learnDaily,trackAccuracy,goalStatus,monthInfo};
