'use strict';
// Volledige laadsessies (standaard 30 en 40 kWh) tot de eerstvolgende vertrektijd, op bekende prijzen.
// Alleen advies. Load balancing en de laadpaalbeveiliging blijven leidend.
const {compareCharging}=require('../planning.cjs');
const {priceSlots}=require('./prices.cjs');
const {nextLocalTime,localParts,dateKey}=require('./time.cjs');

// Aaneengesloten slots samenvoegen tot leesbare blokken.
function blocks(schedule){
  const out=[];
  for(const s of schedule){
    const start=Date.parse(s.start),end=start+s.durationMinutes*60000,last=out.at(-1);
    // Een deels gevuld slot krijgt de werkelijke laadduur niet toegedicht; het blok houdt de slotgrenzen.
    if(last&&Date.parse(last.end)===start){last.end=new Date(end).toISOString();last.kwh+=s.deliveredKwh;last.costEur+=s.costEur;}
    else out.push({start:new Date(start).toISOString(),end:new Date(end).toISOString(),kwh:s.deliveredKwh,costEur:s.costEur});
  }
  return out;
}
function planSessions({priceEntity,settings,solar,now}){
  if(!settings?.enabled)return {status:'disabled'};
  if(!Number.isFinite(settings.maxChargeKw))return {status:'not_configured',reason:'Stel het maximale laadvermogen (kW) in; dat wordt niet geraden.'};
  const departAt=nextLocalTime(now,settings.departureTime);
  const all=priceSlots(priceEntity,now);
  if(!all.length)return {status:'no_prices',reason:'De prijssensor meldt geen toekomstige prijzen.'};
  const window=all.filter(s=>s.start+s.durationMinutes*60000<=departAt);
  if(!window.length)return {status:'no_prices',reason:'Geen bekende prijzen vóór de vertrektijd.'};
  const covered=window.at(-1).start+window.at(-1).durationMinutes*60000;
  const exportValue=Number.isFinite(settings.exportValueEurKwh)?settings.exportValueEurKwh:null;
  const solarAt=ms=>{
    if(exportValue===null)return 0;
    const usual=solar?.hours?.[localParts(ms).hour]?.surplusW;
    return Number.isFinite(usual)?usual/1000:0;
  };
  const slots=window.map(s=>({start:new Date(s.start).toISOString(),durationMinutes:s.durationMinutes,priceEurKwh:s.priceEurKwh,solarKw:solarAt(s.start),availableKw:settings.maxChargeKw}));
  const sessions=settings.sessionKwh.map(kwh=>{
    const result=compareCharging({now:new Date(now).toISOString(),departAt:new Date(departAt).toISOString(),neededKwh:kwh,maxChargeKw:settings.maxChargeKw,efficiency:settings.efficiency,exportOpportunityEurKwh:exportValue??0,slots});
    if(!result.chosen)return {kwh,feasible:false,shortfallKwh:result.strategies.direct.shortfallKwh};
    const chosen=result.strategies[result.chosen];
    return {kwh,feasible:true,strategy:result.chosen,costEur:chosen.costEur,directCostEur:result.strategies.direct.costEur,savingEur:result.expectedSavingEur,gridKwh:chosen.gridKwh,solarKwh:chosen.solarKwh,blocks:blocks(chosen.schedule)};
  });
  return {status:'ready',departAt:new Date(departAt).toISOString(),departDate:dateKey(departAt),pricesKnownUntil:new Date(covered).toISOString(),completeHorizon:covered>=departAt,sessions,
    assumptions:[`Maximaal ${settings.maxChargeKw} kW, rendement ${Math.round(settings.efficiency*100)}%.`,exportValue===null?'Zonnestroom niet meegerekend: geen terugleverwaarde ingesteld.':'Zonverwachting = gebruikelijk overschot per uur uit de eigen historie, geen weersverwachting.','Alleen bekende prijzen; load balancing blijft leidend.']};
}
module.exports={planSessions,blocks};
