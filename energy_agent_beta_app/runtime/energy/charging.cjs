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
// Vergelijking van de plannen die compareCharging doorrekent, zodat zichtbaar is wat de keuze oplevert.
// Zonder terugleverwaarde of zonverwachting wordt het zonplan niet als vergelijking gepresenteerd.
const PLAN_LABELS={direct:'Direct laden',cheapest:'Goedkoopste uren',solar:'Zonneoverschot eerst',combined:'Prijs en zon samen'};
function comparePlans(result,departAt,solarReason){
  return Object.entries(PLAN_LABELS).filter(([key])=>!(solarReason&&key==='combined')).map(([key,label])=>{
    if(solarReason&&key==='solar')return {key,label,available:false,reason:solarReason};
    const plan=result.strategies[key],parts=blocks(plan.schedule),readyAt=parts.at(-1).end;
    return {key,label,available:true,chosen:key===result.chosen,costEur:plan.costEur,savingEur:result.strategies.direct.costEur-plan.costEur,gridKwh:plan.gridKwh,solarKwh:plan.solarKwh,readyAt,marginMinutes:Math.floor((departAt-Date.parse(readyAt))/60000),blocks:parts};
  });
}
function planSessions({priceEntity,settings,solar,now}){
  if(!settings?.enabled)return {status:'disabled'};
  if(!Number.isFinite(settings.maxChargeKw))return {status:'not_configured',reason:'Stel het maximale laadvermogen (kW) in; dat wordt niet geraden.'};
  const departAt=nextLocalTime(now,settings.departureTime);
  const all=priceSlots(priceEntity,now);
  if(!all.length)return {status:'no_prices',reason:'De prijssensor meldt geen toekomstige prijzen.'};
  const health=priceHealth(priceEntity,now,settings.priceMaxAgeMinutes);
  if(!health.ok)return {status:'uncertain_prices',reason:health.reason+' Geen laadadvies.'};
  // Het prijsvak waarin de vertrektijd valt telt mee tot aan vertrek.
  const window=all.filter(s=>s.start<departAt).map(s=>({...s,durationMinutes:Math.min(s.durationMinutes,(departAt-s.start)/60000)}));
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
  const slots=window.map(s=>({start:new Date(s.start).toISOString(),durationMinutes:s.durationMinutes,priceEurKwh:s.priceEurKwh,solarKw:solarAt(s.start),availableKw:settings.maxChargeKw}));
  const solarReason=exportValue===null?'Niet te vergelijken: er is geen terugleverwaarde ingesteld (app-optie export_value_eur_kwh).':slots.some(s=>s.solarKw>0)?null:'Niet te vergelijken: in je eigen historie is vóór de vertrektijd geen zonneoverschot bekend.';
  const sessions=settings.sessionKwh.map(kwh=>{
    const result=compareCharging({now:new Date(now).toISOString(),departAt:new Date(departAt).toISOString(),neededKwh:kwh,maxChargeKw:settings.maxChargeKw,efficiency:settings.efficiency,exportOpportunityEurKwh:exportValue??0,slots});
    if(!result.chosen)return {kwh,feasible:false,shortfallKwh:result.strategies.direct.shortfallKwh};
    const chosen=result.strategies[result.chosen];
    return {kwh,feasible:true,strategy:result.chosen,costEur:chosen.costEur,directCostEur:result.strategies.direct.costEur,savingEur:result.expectedSavingEur,gridKwh:chosen.gridKwh,solarKwh:chosen.solarKwh,chargeHours:chosen.schedule.reduce((sum,x)=>sum+x.chargeMinutes,0)/60,blocks:blocks(chosen.schedule),comparison:comparePlans(result,departAt,solarReason)};
  });
  return {status:'ready',priceSource:{lastSeen:health.lastSeen,kind:'forecast_attributes'},departAt:new Date(departAt).toISOString(),departDate:dateKey(departAt),pricesKnownUntil:new Date(covered).toISOString(),completeHorizon:covered>=departAt&&!gaps.length,gaps,sessions,
    assumptions:[`Maximaal ${settings.maxChargeKw} kW, rendement ${Math.round(settings.efficiency*100)}%.`,exportValue===null?'Zonnestroom niet meegerekend: geen terugleverwaarde ingesteld.':'Zonverwachting = gebruikelijk overschot per uur uit de eigen historie, geen weersverwachting.','Alleen bekende prijzen; load balancing blijft leidend.']};
}
module.exports={planSessions,blocks};
