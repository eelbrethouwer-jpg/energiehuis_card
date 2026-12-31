'use strict';
const crypto=require('node:crypto');
const {compareSavings,hasAmounts}=require('./energy/evaluation.cjs');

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
  if(plan?.status==='ready'&&!(result.powerW?.charger>1000))for(const session of plan.sessions){
    if(!session.feasible)continue;
    const slotKey=`plan-${plan.departDate}-${session.kwh}`;
    const key=crypto.createHash('sha256').update(JSON.stringify([session.blocks.map(b=>[Math.floor(Date.parse(b.start)/900000),b.end]),session.costEur.toFixed(1)])).digest('hex').slice(0,8);
    items.push({id:`${slotKey}-${key}`,slotKey,kind:'charge_plan',createdAt:result.at,expiresAt:plan.departAt,departAt:plan.departAt,departDate:plan.departDate,kwh:session.kwh,inputKwh:session.gridKwh+session.solarKwh,solarKwh:session.solarKwh,blocks:session.blocks,title:`Laadplan ${session.kwh} kWh`,reason:plan.completeHorizon?'Goedkoopste verdeling tot de vertrektijd op bekende prijzen.':'Prijzen zijn nog niet tot de vertrektijd bekend; een goedkoper moment kan later verschijnen.',estimatedSavingEur:session.savingEur,savingBasis:'simulation',expectedCostEur:session.costEur,baselineCostEur:session.directCostEur,risk:'low',action:'Alleen advies. De agent kan laden niet starten, stoppen of wijzigen.'});
  }
  const nl=n=>n.toFixed(1).replace('.',',');
  const patterns=result.patterns,day=String(result.at).slice(0,10),week=Math.floor(Date.parse(result.at)/(7*86400000));
  const expires=days=>new Date(Date.parse(result.at)+days*86400000).toISOString();
  const note=(id,kind,days,title,reason,action,extra={})=>items.push({id,...extra,kind,createdAt:result.at,expiresAt:expires(days),title,reason,estimatedSavingEur:null,savingBasis:'unknown',risk:'low',action});
  for(const a of patterns?.anomalies||[]){const t=anomalyText(a);note(`anomaly-${a.channel}-${day}`,'anomaly',1,t.title,t.reason,t.action);}
  const solar=patterns?.solar;
  if(solar?.typicalKwhPerDay>=3&&solar.surplusHours.length>=2)note(`solar-${week}`,'solar',7,'Terugkerend zonneoverschot',`Rond ${solar.surplusHours.map(h=>h+':00').join(', ')} lever je doorgaans samen ongeveer ${nl(solar.typicalKwhPerDay)} kWh per dag terug.`,'Overweeg verbruik of laden naar deze uren te verplaatsen.');
  const practice=patterns?.practice;
  if(practice?.changeFraction>=0.2&&practice.averageKwhPerDay-practice.previousAverageKwhPerDay>=1)note(`practice-up-${week}`,'practice',7,'Praktijkruimte verbruikt meer',`Gemiddeld ${nl(practice.averageKwhPerDay)} kWh per dag tegen ${nl(practice.previousAverageKwhPerDay)} kWh de week ervoor.`,'Vergelijk verwarming en apparatuur met de vorige week.');
  const standby=patterns?.standby;
  if(standby?.status==='rising'){
    const extra=standby.currentW-standby.referenceW,unsure=standby.practice==='unknown',scope=unsure?' Dit is wat de huissensor meet. Niet vast te stellen is of de praktijkruimte daarin meetelt; de stijging kan dus ook daar zitten.':standby.practice==='excluded'?' Zonder de praktijkruimte.':'';
    // Vaste slotKey: een nieuwe melding vervangt de vorige, zodat er nooit twee over dezelfde stijging staan.
    note(`standby-up-${week}`,'standby',7,unsure?'Gemeten nachtverbruik is gestegen':'Sluipverbruik is gestegen',`'s Nachts nu minstens ${Math.round(standby.currentW)} W, eerder ${Math.round(standby.referenceW)} W. Blijft dat de hele dag zo, dan is het ongeveer ${Math.round(extra*8.76)} kWh per jaar extra.${scope}`,'Kijk welk apparaat er is bijgekomen of aan is blijven staan.',{slotKey:'standby-up'});
  }
  const forecast=result.monthForecast;
  if(forecast?.status==='over_target'||forecast?.status==='at_risk')note(`goal-${day.slice(0,7)}-${forecast.status}`,'goal',7,forecast.status==='over_target'?'Maanddoel wordt waarschijnlijk overschreden':'Maanddoel staat onder druk',`Prognose € ${forecast.rangeEur[0].toFixed(0)}–€ ${forecast.rangeEur[1].toFixed(0)} bij een doel van € ${forecast.targetEur.toFixed(0)}.`,'Bekijk de laadplanning en de grootste verbruikers.');
  return items;
}
function savingsSummary(decisions,outcomes=[]){
  const charge=(decisions||[]).filter(x=>(x.kind==='charge_advice'||x.kind==='charge_plan')&&!x.supersededBy&&x.savingBasis==='simulation'&&Number.isFinite(x.estimatedSavingEur));
  const measured=outcomes.filter(hasAmounts);
  const followed=outcomes.filter(o=>o.followed==='yes'||o.followed==='partly').length;
  const last=charge.at(-1)||null;
  return {estimatedRealisedEur:measured.length?measured.reduce((s,o)=>s+o.estimatedDifferenceEur,0):null,estimatedCount:measured.length,followedCount:followed,latestSimulatedOpportunityEur:last?.estimatedSavingEur??null,latestAdviceId:last?.id??null,verifiedSavingEur:null,verifiedCount:0,outcomesRecorded:outcomes.length,comparison:compareSavings(outcomes),explanation:'Een advies is geen bewezen besparing. Zonder gemeten uitkomst en betrouwbare vergelijking blijft gerealiseerde besparing onbekend.'};
}
// Eén tekst voor de melding, met erbij of de praktijkruimte meetelt.
function anomalyText(a){
  const title=a.channel==='practice'?'Ongewoon verbruik praktijkruimte':a.practice==='unknown'?'Ongewoon stroomverbruik':'Ongewoon huisverbruik';
  const scope=a.practice==='excluded'?' Zonder de praktijkruimte.':a.practice==='unknown'?' Dit kan ook de praktijkruimte zijn; die is niet apart gemeten.':'';
  return {title,reason:`Nu ${Math.round(a.watts)} W; op dit uur is ${Math.round(a.usualWatts)} W gebruikelijk (${a.daysCompared} dagen).${scope}`,action:'Controleer welke apparaten aanstaan.'};
}
module.exports={adviceFrom,savingsSummary,anomalyText};
