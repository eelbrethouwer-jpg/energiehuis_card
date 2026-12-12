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
  return items;
}
function savingsSummary(decisions,outcomes=[]){
  const charge=(decisions||[]).filter(x=>x.kind==='charge_advice'&&x.savingBasis==='simulation'&&Number.isFinite(x.estimatedSavingEur));
  const last=charge.at(-1)||null;
  return {latestSimulatedOpportunityEur:last?.estimatedSavingEur??null,latestAdviceId:last?.id??null,verifiedSavingEur:null,verifiedCount:0,outcomesRecorded:outcomes.length,explanation:'Een advies is geen bewezen besparing. Zonder gemeten uitkomst en betrouwbare vergelijking blijft gerealiseerde besparing onbekend.'};
}
module.exports={adviceFrom,savingsSummary};
