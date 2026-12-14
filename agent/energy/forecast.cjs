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
    components,missing:complete?[]:['gas'],fixedEur:fixed,fixedIncluded,
    limitations:['Maandkosten; geen jaarverwachting en geen termijnbedrag.','Geen correctie voor seizoen of weer: gebaseerd op de laatste 14 volledige dagen.']};
}
// Eerste prognose per maand bewaren en na afloop vergelijken met dezelfde kostendelen uit een volledige maandstand.
function trackAccuracy(memory,forecast,history,now,monthKey){
  memory.forecasts||={};
  if(forecast.monthlyForecast!=null&&!memory.forecasts[monthKey]&&localParts(now).day<=20)memory.forecasts[monthKey]={madeAt:new Date(now).toISOString(),forecastEur:forecast.monthlyForecast,complete:forecast.quality==='indicative',components:forecast.components,fixedEur:forecast.fixedEur,fixedIncluded:forecast.fixedIncluded};
  for(const [key,entry] of Object.entries(memory.forecasts)){
    const month=history.data.months[key];
    // Een eerder opgeslagen definitieve realisatie (actualEur) heeft geen bronbewijs van maandafsluiting: onbevestigd (legacy).
    // De oorspronkelijke waarde blijft staan; hij wordt alleen niet meer als definitief getoond.
    // Ook voor de lopende of een toekomstige maand: een opgeslagen actualEur is nooit bewezen definitief (ENERGY-11).
    if(entry.actualEur!==undefined){entry.realisation='legacy_unconfirmed';continue;}
    if(key>=monthKey||!month)continue;
    // Zonder vastgelegde kostendelen of zonder gas in de voorspelling is er niets gelijkwaardigs te vergelijken.
    // Is de betekenis van de sensoren sindsdien veranderd (vaste kosten wel of niet inbegrepen), dan niet vergelijken.
    const redefined=typeof entry.fixedIncluded==='boolean'&&typeof forecast.fixedIncluded==='boolean'&&entry.fixedIncluded!==forecast.fixedIncluded;
    if(!entry.components||!entry.complete||redefined){entry.realisation='not_comparable';delete entry.estimatedActualEur;delete entry.estimatedAsOf;continue;}
    const complete=field=>Number.isFinite(month[field])&&endOfMonth(month[field+'At'],key);
    const fields=['electricityMonth',...(entry.components.includes('gas')?['gasMonth']:[])];
    if(!fields.every(field=>Number.isFinite(month[field]))){entry.realisation='partial';continue;}
    const sum=fields.reduce((total,field)=>total+month[field],0)+(entry.fixedEur||0),asOf=fields.map(field=>month[field+'At']).sort()[0];
    // Geen enkele bron bevestigt dat een maand is afgesloten. Een stand uit het laatste kwartier is daarom hooguit
    // een schatting van de eindstand, anders een tussenstand.
    delete entry.partialActualEur;delete entry.partialAsOf;delete entry.estimatedActualEur;delete entry.estimatedAsOf;
    Object.assign(entry,fields.every(complete)?{realisation:'estimated_final',estimatedActualEur:sum,estimatedAsOf:asOf}:{realisation:'partial',partialActualEur:sum,partialAsOf:asOf});
  }
  for(const key of Object.keys(memory.forecasts).sort().slice(0,-24))delete memory.forecasts[key];
  // Soorten uitkomst: partial (tussenstand), estimated_final (stand uit het laatste kwartier), legacy_unconfirmed (oude claim),
  // not_comparable. Een bewezen 'definitief' bestaat niet: geen bron bevestigt een afgesloten maand.
  return Object.entries(memory.forecasts).map(([month,e])=>{const {actualEur,...rest}=e;return e.realisation==='legacy_unconfirmed'?{month,...rest,legacyActualEur:actualEur,confirmed:false}:{month,...e};});
}
// De laatste stand moet uit het laatste kwartier van de maand komen.
function endOfMonth(stamp,key){
  const t=Date.parse(stamp||'');
  return Number.isFinite(t)&&dateKey(t).startsWith(key)&&!dateKey(t+900000).startsWith(key);
}
// Opgeslagen prognose: alleen velden waarop trackAccuracy vertrouwt. Een beschadigd record vervalt (het origineel
// blijft door de opslag bewaard); oudere records zonder componenten zijn geldig en 'niet vergelijkbaar'.
const number=v=>v===undefined||Number.isFinite(v),stamp=v=>v===undefined||(typeof v==='string'&&Number.isFinite(Date.parse(v)));
const forecastEntry=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&stamp(v.madeAt)&&Number.isFinite(v.forecastEur)&&(v.complete===undefined||typeof v.complete==='boolean')
  &&(v.components===undefined||(Array.isArray(v.components)&&v.components.every(c=>typeof c==='string')))&&number(v.fixedEur)&&(v.fixedIncluded===undefined||typeof v.fixedIncluded==='boolean')
  &&number(v.actualEur)&&number(v.estimatedActualEur)&&number(v.partialActualEur)&&stamp(v.estimatedAsOf)&&stamp(v.partialAsOf)&&(v.realisation===undefined||typeof v.realisation==='string');
const forecastMonthKey=k=>/^\d{4}-(0[1-9]|1[0-2])$/.test(k);
module.exports={historyForecast,trackAccuracy,goalStatus,monthInfo,forecastEntry,forecastMonthKey};
