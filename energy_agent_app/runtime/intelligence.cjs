'use strict';
const crypto=require('node:crypto');

function adviceFrom(result,config){
  const items=[];
  const cost=result.costs;
  if(cost.electricityMonth!==null&&cost.knownMonthly!==null&&cost.knownMonthly>=0.8*cost.targetEur){
    const month=result.at.slice(0,7);
    items.push({id:`budget-${month}`,kind:'budget',createdAt:result.at,expiresAt:new Date(Date.parse(result.at)+31*86400000).toISOString(),title:'Maandbudget nadert',reason:`Gemeten stroomkosten en bekende vaste kosten zijn € ${cost.knownMonthly.toFixed(2)} bij een doel van € ${cost.targetEur.toFixed(2)}.`,estimatedSavingEur:null,savingBasis:'unknown',risk:'low',action:'Bekijk grote verbruikers en ontbrekende gaskosten. Geen apparaatbediening.'});
  }
  const price=result.readings?.price?.value,charger=result.powerW?.charger;
  if(Number.isFinite(price)&&price>=0.35&&charger===0){
    items.push({id:`charge-price-${result.at.slice(0,13)}`,kind:'charge_timing',createdAt:result.at,expiresAt:new Date(Date.parse(result.at)+3600000).toISOString(),title:'Controleer het laadmoment',reason:`De huidige stroomprijs is € ${price.toFixed(3)}/kWh. Goedkopere toekomstige uren zijn nog niet bevestigd.`,estimatedSavingEur:null,savingBasis:'unknown',risk:'low',action:'Bekijk een laadplanning voordat je zelf start. De agent bedient de laadpaal niet.'});
  }
  const charge=result.charging;
  if(charge?.kind==='simulation'&&charge.chosen&&Number.isFinite(charge.expectedSavingEur)&&charge.expectedSavingEur>0){
    const chosen=charge.strategies[charge.chosen];
    const key=crypto.createHash('sha256').update(JSON.stringify({schedule:chosen.schedule,cost:chosen.costEur})).digest('hex').slice(0,12);
    items.push({id:`charge-${key}`,kind:'charge_advice',createdAt:result.at,expiresAt:chosen.schedule.at(-1)?.start||result.at,title:'Laadplanning ter beoordeling',reason:`Scenario ${charge.chosen} vergelijkt een volledige laadsessie met direct laden.`,estimatedSavingEur:charge.expectedSavingEur,savingBasis:'simulation',expectedCostEur:chosen.costEur,baselineCostEur:charge.strategies.direct.costEur,risk:'low',action:'Alleen advies. De agent kan laden niet starten, stoppen of wijzigen.'});
  }
  const plan=result.chargingPlan;
  // Tijdens een lopende laadsessie geen nieuwe plannen: de al geladen kWh is hier niet bekend.
  if(plan?.status==='ready'&&!(result.powerW?.charger>1000))for(const session of plan.sessions.filter(x=>x.kind!=='reference'||!plan.sessions.some(y=>y.kind==='personal'))){
    if(!session.feasible)continue;
    const slotKey=`plan-${plan.departDate}-${session.kwh}`;
    const key=crypto.createHash('sha256').update(JSON.stringify([session.blocks.map(b=>[Math.floor(Date.parse(b.start)/900000),b.end]),session.costEur.toFixed(1)])).digest('hex').slice(0,8);
    items.push({id:`${slotKey}-${key}`,slotKey,kind:'charge_plan',createdAt:result.at,expiresAt:plan.departAt,departAt:plan.departAt,departDate:plan.departDate,kwh:session.kwh,blocks:session.blocks,powerSource:plan.powerBasis?.source??null,powerUsedKw:plan.powerBasis?.usedKw??null,title:session.kind==='personal'?`Laadplan Cupra: ${session.personal.label.replace('Persoonlijk: ','')} (${session.kwh.toFixed(1).replace('.',',')} kWh)`:`Laadplan ${session.kwh} kWh`,reason:(plan.completeHorizon?'Goedkoopste verdeling tot de vertrektijd op bekende prijzen.':plan.durationBasis==='inferred'?'Goedkoopste verdeling op afgeleide prijsvakken; volledigheid tot de vertrektijd is niet aan te tonen.':'Prijzen zijn nog niet tot de vertrektijd bekend; een goedkoper moment kan later verschijnen.')+(plan.priceSource?.freshness==='unverified'?' Onzeker: actualiteit van de prijsverwachting niet aantoonbaar.':''),estimatedSavingEur:session.savingEur,savingBasis:'simulation',expectedCostEur:session.costEur,baselineCostEur:session.directCostEur,risk:'low',action:'Alleen advies. De agent kan laden niet starten, stoppen of wijzigen.'});
  }
  const nl=n=>n.toFixed(1).replace('.',',');
  const patterns=result.patterns,day=String(result.at).slice(0,10),week=Math.floor(Date.parse(result.at)/(7*86400000));
  const expires=days=>new Date(Date.parse(result.at)+days*86400000).toISOString();
  const note=(id,kind,days,title,reason,action)=>items.push({id,kind,createdAt:result.at,expiresAt:expires(days),title,reason,estimatedSavingEur:null,savingBasis:'unknown',risk:'low',action});
  for(const a of patterns?.anomalies||[])note(`anomaly-${a.channel}-${day}`,'anomaly',1,a.channel==='practice'?'Ongewoon verbruik praktijkruimte':'Ongewoon huisverbruik',`Nu ${Math.round(a.watts)} W; op dit uur is ${Math.round(a.usualWatts)} W gebruikelijk (${a.daysCompared} dagen).`,'Controleer welke apparaten aanstaan.');
  const solar=patterns?.solar;
  if(solar?.typicalKwhPerDay>=3&&solar.surplusHours.length>=2)note(`solar-${week}`,'solar',7,'Terugkerend zonneoverschot',`Rond ${solar.surplusHours.map(h=>h+':00').join(', ')} lever je doorgaans samen ongeveer ${nl(solar.typicalKwhPerDay)} kWh per dag terug.`,'Overweeg verbruik of laden naar deze uren te verplaatsen.');
  const practice=patterns?.practice;
  if(practice?.changeFraction>=0.2&&practice.averageKwhPerDay-practice.previousAverageKwhPerDay>=1)note(`practice-up-${week}`,'practice',7,'Praktijkruimte verbruikt meer',`Gemiddeld ${nl(practice.averageKwhPerDay)} kWh per dag tegen ${nl(practice.previousAverageKwhPerDay)} kWh de week ervoor.`,'Vergelijk verwarming en apparatuur met de vorige week.');
  const standby=patterns?.standby;
  // Drempel 150 W is een werkafspraak, geen norm: de tekst noemt het cijfer en de onzekerheid. Eurobedrag alleen met gemeten gemiddeld tarief.
  if(standby?.baselineW>=150)note(`standby-${week}`,'standby',7,'Hoog sluipverbruik',`Het laagste nachtvermogen is meestal ongeveer ${Math.round(standby.baselineW)} W (${standby.nights} nachten, ${standby.quality==='indicative'?'indicatief':'beperkt'}). Dat is ruim ${Math.round(standby.annualKwh)} kWh per jaar${Number.isFinite(standby.annualCostEur)?`, ongeveer € ${nl(standby.annualCostEur)} bij het gemeten gemiddelde tarief`:' (bedrag onbekend: geen gemeten gemiddeld tarief)'}. ${standby.basis}`,'Loop apparaten na die ’s nachts aan blijven staan (standby, laders, oude koelkast, circulatiepompen). Alleen advies.');
  const forecast=result.monthForecast;
  if(forecast?.status==='over_target'||forecast?.status==='at_risk')note(`goal-${day.slice(0,7)}-${forecast.status}`,'goal',7,forecast.status==='over_target'?'Maanddoel wordt waarschijnlijk overschreden':'Maanddoel staat onder druk',`Prognose € ${forecast.rangeEur[0].toFixed(0)}–€ ${forecast.rangeEur[1].toFixed(0)} bij een doel van € ${forecast.targetEur.toFixed(0)}.`,'Bekijk de laadplanning en de grootste verbruikers.');
  return items;
}
function savingsSummary(decisions,outcomes=[]){
  const charge=(decisions||[]).filter(x=>(x.kind==='charge_advice'||x.kind==='charge_plan')&&!x.supersededBy&&x.savingBasis==='simulation'&&Number.isFinite(x.estimatedSavingEur));
  const measured=outcomes.filter(o=>Number.isFinite(o.estimatedDifferenceEur));
  const followed=outcomes.filter(o=>o.followed==='yes'||o.followed==='partly').length;
  const last=charge.at(-1)||null;
  return {estimatedRealisedEur:measured.length?measured.reduce((s,o)=>s+o.estimatedDifferenceEur,0):null,estimatedCount:measured.length,followedCount:followed,latestSimulatedOpportunityEur:last?.estimatedSavingEur??null,latestAdviceId:last?.id??null,verifiedSavingEur:null,verifiedCount:0,outcomesRecorded:outcomes.length,explanation:'Een advies is geen bewezen besparing. Zonder gemeten uitkomst en betrouwbare vergelijking blijft gerealiseerde besparing onbekend.'};
}
module.exports={adviceFrom,savingsSummary};
