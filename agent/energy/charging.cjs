'use strict';
// Volledige laadsessies (standaard 30 en 40 kWh) tot de eerstvolgende vertrektijd, op bekende prijzen.
// Alleen advies. Load balancing en de laadpaalbeveiliging blijven leidend.
const {compareCharging}=require('../planning.cjs');
const {priceSlots,priceHealth}=require('./prices.cjs');
const {nextLocalTime,localParts,dateKey}=require('./time.cjs');

// Aaneengesloten slots samenvoegen tot leesbare blokken.
// Een blok loopt zo lang als er werkelijk geladen wordt. Een deels gebruikt slot sluit aan op het volgende blok.
function blocks(schedule){
  const out=[];
  schedule.forEach((s,i)=>{
    const slotStart=Date.parse(s.start),slotEnd=slotStart+s.durationMinutes*60000,used=(s.chargeMinutes??s.durationMinutes)*60000;
    const last=out.at(-1),next=schedule[i+1];
    const joinsNext=next&&Date.parse(next.start)===slotEnd&&!(last&&Date.parse(last.end)===slotStart);
    const start=joinsNext?slotEnd-used:slotStart,end=start+used;
    if(last&&Math.abs(Date.parse(last.end)-start)<1000){last.end=new Date(end).toISOString();last.kwh+=s.deliveredKwh;last.costEur+=s.costEur;last.chargeMinutes+=used/60000;}
    else out.push({start:new Date(start).toISOString(),end:new Date(end).toISOString(),kwh:s.deliveredKwh,costEur:s.costEur,chargeMinutes:used/60000});
  });
  return out;
}
function planSessions({priceEntity,settings,solar,now}){
  if(!settings?.enabled)return {status:'disabled'};
  if(!Number.isFinite(settings.maxChargeKw))return {status:'not_configured',reason:'Stel het maximale laadvermogen (kW) in; dat wordt niet geraden.'};
  // Waargenomen vermogen (alleen als ingeschakeld en genoeg historie) is nooit hoger dan de ingestelde bovengrens.
  const obs=settings.useObservedPower!==false?settings.observed:null;
  const planKw=obs&&Number.isFinite(obs.effectiveKw)?Math.min(settings.maxChargeKw,obs.effectiveKw):settings.maxChargeKw;
  const powerBasis={source:planKw<settings.maxChargeKw?'observed':'configured',maxKw:settings.maxChargeKw,usedKw:planKw,observedMedianKw:obs?.medianKw??null,observedHours:obs?.hours??0,quality:obs?.quality??'not_used'};
  const departAt=nextLocalTime(now,settings.departureTime);
  const all=priceSlots(priceEntity,now);
  if(!all.length)return {status:'no_prices',reason:'De prijssensor meldt geen toekomstige prijzen.'};
  const health=priceHealth(priceEntity,now,settings.priceMaxAgeMinutes);
  if(!health.ok)return {status:'uncertain_prices',reason:health.reason+' Geen laadadvies.'};
  const window=all.filter(s=>s.start+s.durationMinutes*60000<=departAt);
  if(!window.length)return {status:'no_prices',reason:'Geen bekende prijzen vóór de vertrektijd.'};
  const covered=window.at(-1).start+window.at(-1).durationMinutes*60000;
  // Ook gaten midden in de periode tellen: alleen aaneengesloten prijzen van nu tot vertrek is volledig.
  const gaps=[];
  let reached=now;
  for(const s of window){if(s.start-reached>60000)gaps.push({from:new Date(reached).toISOString(),to:new Date(s.start).toISOString()});reached=s.start+s.durationMinutes*60000;}
  const exportValue=Number.isFinite(settings.exportValueEurKwh)?settings.exportValueEurKwh:null;
  const solarAt=ms=>{
    if(exportValue===null)return 0;
    const usual=solar?.hours?.[localParts(ms).hour]?.surplusW;
    return Number.isFinite(usual)?usual/1000:0;
  };
  const slots=window.map(s=>({start:new Date(s.start).toISOString(),durationMinutes:s.durationMinutes,priceEurKwh:s.priceEurKwh,solarKw:solarAt(s.start),availableKw:planKw}));
  const sessions=settings.sessionKwh.map(kwh=>{
    const result=compareCharging({now:new Date(now).toISOString(),departAt:new Date(departAt).toISOString(),neededKwh:kwh,maxChargeKw:planKw,efficiency:settings.efficiency,exportOpportunityEurKwh:exportValue??0,slots});
    if(!result.chosen)return {kwh,feasible:false,shortfallKwh:result.strategies.direct.shortfallKwh};
    const chosen=result.strategies[result.chosen];
    return {kwh,feasible:true,strategy:result.chosen,costEur:chosen.costEur,directCostEur:result.strategies.direct.costEur,savingEur:result.expectedSavingEur,gridKwh:chosen.gridKwh,solarKwh:chosen.solarKwh,chargeHours:chosen.schedule.reduce((sum,x)=>sum+x.chargeMinutes,0)/60,blocks:blocks(chosen.schedule)};
  });
  // Aangenomen vakduren: dan is niet aan te tonen dat de prijzen de hele periode dekken.
  const assumed=window.some(s=>s.assumed),durationBasis=assumed?'inferred':window.every(s=>s.explicit)?'source':'quarter';
  const unverified=health.freshness!=='verified';
  return {status:'ready',powerBasis,priceSource:{lastSeen:health.lastSeen,kind:'forecast_attributes',freshness:health.freshness},durationBasis,departAt:new Date(departAt).toISOString(),departDate:dateKey(departAt),pricesKnownUntil:new Date(covered).toISOString(),completeHorizon:covered>=departAt&&!gaps.length&&!assumed,gaps,sessions,
    assumptions:['Het opgegeven vermogen is een bovengrens: de load balancing in Home Assistant en de laadpaal bepalen het werkelijke vermogen en kunnen het verlagen. Dit advies houdt daar geen rekening mee en stuurt niets aan; plan dus marge in.',(powerBasis.source==='observed'?`Rekenvermogen ${planKw.toFixed(1).replace('.',',')} kW: de waargenomen mediaan (${obs.basis}) ligt onder de bovengrens van ${settings.maxChargeKw} kW.`:`Rekenvermogen ${settings.maxChargeKw} kW (de bovengrens${obs&&obs.quality==='insufficient_history'?`; nog te weinig laadhistorie: ${obs.hours} van ${obs.neededHours} uren`:''}).`),`Rendement ${Math.round(settings.efficiency*100)}%.`,exportValue===null?'Zonnestroom niet meegerekend: geen terugleverwaarde ingesteld.':'Zonverwachting = gebruikelijk overschot per uur uit de eigen historie, geen weersverwachting.','Alleen bekende prijzen; load balancing blijft leidend.',
      ...(unverified?['Onzeker: het publicatiemoment van de prijsverwachting is niet bekend; controleer of de prijzen actueel zijn.']:[]),
      ...(assumed?['Onzeker: de bron noemt geen vakduur; die is uit de tijdstippen afgeleid.']:[])]};
}
module.exports={planSessions,blocks};
