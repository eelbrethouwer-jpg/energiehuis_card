'use strict';
// Maandprognose uit gemeten maandstand plus gebruikelijke dagkosten. Ontbrekend gas maakt de uitkomst
// een ondergrens en nooit een "op koers".
const {quantile,median}=require('./patterns.cjs');
const {localParts}=require('./time.cjs');

function monthInfo(now){const p=localParts(now);return {day:p.day,days:new Date(Date.UTC(p.year,p.month,0)).getUTCDate()};}
function goalStatus(low,high,target,complete){
  if(low>target)return 'over_target';
  if(!complete)return 'unknown';
  return high<=target?'on_track':'at_risk';
}
function historyForecast({history,costs,now,target,fixedMonthly=0}){
  const measured=costs?.electricityMonth;
  if(!Number.isFinite(measured))return {quality:'insufficient_data',status:'unknown',targetEur:target};
  const daily=history.completeDays('electricityCostToday',now,14).map(x=>x.value);
  if(daily.length<7)return {quality:'insufficient_history',status:'unknown',targetEur:target,daysAvailable:daily.length};
  const {day,days}=monthInfo(now),remaining=days-day;
  const gas=Number.isFinite(costs.gasMonth)?costs.gasMonth:null;
  // Gas heeft alleen een maandstand; die schaalt lineair met de verstreken dagen.
  const gasTotal=gas===null?0:gas*days/day;
  const total=q=>measured+q*remaining+gasTotal+fixedMonthly;
  const low=total(quantile(daily,0.25)),mid=total(median(daily)),high=total(quantile(daily,0.75));
  const complete=gas!==null;
  return {quality:complete?'indicative':'lower_bound',basis:'measured_month_plus_daily_median',daysAvailable:daily.length,monthlyForecast:mid,rangeEur:[low,high],targetEur:target,headroomEur:target-mid,status:goalStatus(low,high,target,complete)};
}
// Eerste prognose per maand bewaren en na afloop vergelijken met de laatst gemeten maandstand.
function trackAccuracy(memory,forecast,history,now,monthKey){
  memory.forecasts||={};
  if(forecast.monthlyForecast!=null&&!memory.forecasts[monthKey]&&localParts(now).day<=20)memory.forecasts[monthKey]={madeAt:new Date(now).toISOString(),forecastEur:forecast.monthlyForecast,complete:forecast.quality==='indicative'};
  for(const [key,entry] of Object.entries(memory.forecasts)){
    const month=history.data.months[key];
    if(key>=monthKey||entry.actualEur!==undefined||!Number.isFinite(month?.electricityMonth))continue;
    if(entry.complete&&!Number.isFinite(month.gasMonth))continue;
    entry.actualKnownEur=month.electricityMonth+(month.gasMonth||0);
    entry.actualEur=entry.actualKnownEur;
  }
  for(const key of Object.keys(memory.forecasts).sort().slice(0,-24))delete memory.forecasts[key];
  return Object.entries(memory.forecasts).map(([month,e])=>({month,...e}));
}
module.exports={historyForecast,trackAccuracy,goalStatus,monthInfo};
