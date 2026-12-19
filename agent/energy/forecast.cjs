'use strict';
// Maandprognose uit gemeten maandstand plus gebruikelijke dagkosten. Ontbrekend gas maakt de uitkomst
// een ondergrens en nooit een "op koers".
const {quantile,median}=require('./patterns.cjs');
const {localParts,dateKey,zonedToUtc}=require('./time.cjs');
const DAY=86400000;
// Onder deze verstreken tijd zegt een maandstand gas niets over de hele maand.
const MIN_GAS_DAYS=3;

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
  const measured=costs?.electricityMonth;
  if(!Number.isFinite(measured))return {quality:'insufficient_data',status:'unknown',targetEur:target};
  const daily=history.completeDays('electricityCostToday',now,14).map(x=>x.value);
  if(daily.length<7)return {quality:'insufficient_history',status:'unknown',targetEur:target,daysAvailable:daily.length};
  const {days,elapsed,remaining}=monthInfo(now);
  const gas=Number.isFinite(costs.gasMonth)?costs.gasMonth:null;
  const gasUsable=gas!==null&&elapsed>=MIN_GAS_DAYS;
  // Gas heeft alleen een maandstand; die schaalt met de werkelijk verstreken tijd.
  const gasTotal=gas===null?0:gasUsable?gas*days/elapsed:gas;
  // Staan de vaste kosten al in de sensoren, dan niet nog eens optellen.
  const fixed=fixedIncluded?0:fixedMonthly;
  const total=q=>measured+q*remaining+gasTotal+fixed;
  const low=total(quantile(daily,0.25)),mid=total(median(daily)),high=total(quantile(daily,0.75));
  const complete=gasUsable;
  const components=['electricity',...(gas===null?[]:['gas']),...(fixed>0||fixedIncluded?['fixed']:[])];
  return {quality:complete?'indicative':'lower_bound',basis:'measured_month_plus_daily_median',period:'month',daysAvailable:daily.length,monthlyForecast:mid,rangeEur:[low,high],targetEur:target,headroomEur:target-mid,status:goalStatus(low,high,target,complete),
    components,missing:complete?[]:['gas'],fixedEur:fixed,
    limitations:['Maandkosten; geen jaarverwachting en geen termijnbedrag.','Geen correctie voor seizoen of weer: gebaseerd op de laatste 14 volledige dagen.']};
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
module.exports={historyForecast,trackAccuracy,goalStatus,monthInfo};
