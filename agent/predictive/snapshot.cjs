'use strict';
// C · Read-only samenstelling voor Energy Agent en dashboard. Verbindt validator -> EV-engine -> prijsverwachting -> laadadvies.
// Hergebruikt de bestaande prijsmodules (energy/prices.cjs, energy/time.cjs). Leest alleen de aangeleverde HA-entiteiten; schrijft niets en roept geen service aan.
// Elke waarde draagt een label: measurement | estimate | forecast | missing. Onbetrouwbare voertuigdata levert nooit een nieuw uitsteladvies (UNCERTAIN).
const {validateVehicle,STATUS}=require('./vehicle-validator.cjs');
const ev=require('./ev-intelligence.cjs');
const {forecast,hourly}=require('./price-forecast.cjs');
const {advise}=require('./charging-advisor.cjs');
const {priceSlots,priceHealth}=require('../energy/prices.cjs');
const {nextLocalTime}=require('../energy/time.cjs');
const label=f=>f.status===STATUS.CURRENT?'measurement':(f.value===null||f.value===undefined?'missing':'unverified');
// input: {now, vehicle:{fields,times}, priceEntity, history:[{t,p}], drivers, driverHistory, settings:{departureTime:'HH:MM',maxChargeKw,efficiency,targetPct,definitionsProven,...}, waitCount}
function buildSnapshot(input){
  const {now,vehicle={},priceEntity=null,history=[],drivers=null,driverHistory=null,settings={},waitCount=0,nextKnownPriceAt=null}=input||{};
  const validation=validateVehicle({fields:vehicle.fields||{},times:vehicle.times||{},now,config:{definitionsProven:!!settings.definitionsProven,fieldsFromVehicleReport:!!settings.fieldsFromVehicleReport}});
  const need=ev.neededEnergy({validation,targetPct:settings.targetPct,efficiency:settings.efficiency,definitionsProven:!!settings.definitionsProven});
  const health=priceHealth(priceEntity,now,settings.priceMaxAgeMinutes);
  const known=health.ok?priceSlots(priceEntity,now):[];
  const fc=forecast({known,history,now,drivers,driverHistory});
  let departAt=null;try{departAt=settings.departureTime?nextLocalTime(now,settings.departureTime):null;}catch(_){departAt=null;}
  const advice=advise({now,departAt,vehicle:{usable:need.value!==null,neededGridKwh:need.value,reason:need.reason},maxChargeKw:settings.maxChargeKw,known,forecast:fc,nextKnownPriceAt,settings:{...(settings.advisor||{}),waitCount}});
  return {schema:'predictive-snapshot/1',generatedAt:new Date(now).toISOString(),readOnly:true,
    vehicle:{quality:validation.quality,usableForAdvice:validation.usableForAdvice,layers:Object.fromEntries(Object.entries(validation.layers).map(([k,v])=>[k,v.status])),
      fields:Object.fromEntries(Object.entries(validation.fields).map(([k,v])=>[k,{value:v.value,status:v.status,label:label(v)}])),consistency:validation.consistency,reasons:validation.reasons},
    neededEnergy:need.value===null?{value:null,label:'missing',reason:need.reason}:{value:need.value,label:'estimate',basis:need.basis},
    prices:{health,knownHours:hourly(known).map(h=>({start:new Date(h.t).toISOString(),priceEurKwh:h.p,label:'known'})),
      forecastHours:fc.hours.filter(h=>h.kind==='forecast').map(h=>({start:new Date(h.start).toISOString(),priceEurKwh:h.price,low:h.low,high:h.high,label:'forecast'})),
      partialHours:fc.hours.filter(h=>h.kind==='partial').map(h=>({start:new Date(h.start).toISOString(),knownMinutes:h.knownMinutes,knownPriceEurKwh:h.knownPrice,unknownMinutes:h.unknownMinutes,forecastRemainderPriceEurKwh:h.forecastRemainderPrice??null,label:'partial'})),
      forecastProvenance:{generatedAt:fc.generatedAt===null||fc.generatedAt===undefined?null:new Date(fc.generatedAt).toISOString(),asOf:fc.asOf===null||fc.asOf===undefined?null:new Date(fc.asOf).toISOString()},
      forecastStatus:fc.status,forecastNotes:fc.notes||[],explanation:fc.explanation||null,horizonHours:fc.horizonHours||0},
    advice,labels:{measurement:'gemeten',estimate:'schatting',forecast:'verwachting',known:'bevestigd tarief',missing:'ontbreekt'}};
}
module.exports={buildSnapshot};
