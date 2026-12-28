'use strict';
// C · Read-only samenstelling voor Energy Agent en dashboard. Verbindt validator -> EV-engine -> prijsverwachting -> laadadvies.
// Hergebruikt de bestaande prijsmodules (energy/prices.cjs, energy/time.cjs). Leest alleen de aangeleverde HA-entiteiten; schrijft niets en roept geen service aan.
// Elke waarde draagt een label: measurement | estimate | forecast | missing. Onbetrouwbare voertuigdata levert nooit een nieuw uitsteladvies (UNCERTAIN).
const {validateVehicle,STATUS}=require('./vehicle-validator.cjs');
const ev=require('./ev-intelligence.cjs');
const {forecast,hourly}=require('./price-forecast.cjs');
const {advise}=require('./charging-advisor.cjs');
const {priceHealth}=require('../energy/prices.cjs');
const {learnedPredictor}=require('./price-learning.cjs');
const {parseTariffs,currentPrice}=require('./zonneplan-prices.cjs');
const {nextLocalTime}=require('../energy/time.cjs');
const label=f=>f.status===STATUS.CURRENT?'measurement':(f.value===null||f.value===undefined?'missing':'unverified');
// input: {now, vehicle:{fields,times}, priceEntity, history:[{t,p}], drivers, driverHistory, settings:{departureTime:'HH:MM',maxChargeKw,efficiency,targetPct,definitionsProven,...}, waitCount}
function buildSnapshot(input){
  const {now,vehicle={},priceEntity=null,history=[],drivers=null,driverHistory=null,learning=null,settings={},waitCount=0,nextKnownPriceAt=null}=input||{};
  const validation=validateVehicle({fields:vehicle.fields||{},times:vehicle.times||{},now,config:{definitionsProven:!!settings.definitionsProven,fieldsFromVehicleReport:!!settings.fieldsFromVehicleReport}});
  let need=ev.neededEnergy({validation,targetPct:settings.targetPct,efficiency:settings.efficiency,definitionsProven:!!settings.definitionsProven});
  // Praktijkacceptatie: de eigenaar kan de te laden netenergie handmatig opgeven (bv. 30 of 40 kWh). Dat is NIET uit voertuigdata afgeleid en wordt zo gelabeld; alleen een positief, aannemelijk getal telt.
  const manual=Number.isFinite(settings.manualNeededKwh)&&settings.manualNeededKwh>0&&settings.manualNeededKwh<=100?settings.manualNeededKwh:null;
  if(need.value===null&&manual!==null)need={value:manual,basis:'handmatig opgegeven door de eigenaar; niet uit voertuigdata afgeleid',kind:'manual'};
  const health=priceHealth(priceEntity,now,settings.priceMaxAgeMinutes);
  // Prijzen worden gelezen zoals de kaart dat doet (1e-7 euro, Zonneplan-attributen); een niet-actuele sensor levert geen bekende prijzen, een actuele sensor zonder leesbare lijst levert een UITLEG.
  const parsed=parseTariffs(priceEntity,now),priceProblems=health.ok?parsed.problems:[{code:'sensor_not_current',uitleg:health.reason},...parsed.problems];
  const known=health.ok?parsed.slots:[];
  const learned=learning?learnedPredictor({evaluation:learning.evaluation,weather:learning.weather,history,known:hourly(known),now}):null;
  const fc=forecast({known,history,now,drivers,driverHistory,learned});
  let departAt=null;try{departAt=settings.departureTime?nextLocalTime(now,settings.departureTime):null;}catch(_){departAt=null;}
  const advice=advise({now,departAt,vehicle:{usable:need.value!==null,neededGridKwh:need.value,reason:need.reason},maxChargeKw:settings.maxChargeKw,known,forecast:fc,nextKnownPriceAt,priceProblems,settings:{...(settings.advisor||{}),waitCount}});
  // Indicatieve laadbehoefte uit de voertuigdata, UITSLUITEND ter vergelijking: ze wordt niet voor het advies gebruikt zolang de meetdefinities onbewezen zijn.
  let indicative={value:null,used:false,reason:'niet berekend'};
  try{
    const vi=validateVehicle({fields:vehicle.fields||{},times:vehicle.times||{},now,config:{definitionsProven:true,fieldsFromVehicleReport:!!settings.fieldsFromVehicleReport}});
    const n=ev.neededEnergy({validation:vi,targetPct:settings.targetPct,efficiency:settings.efficiency,definitionsProven:true});
    indicative=n.value===null?{value:null,used:false,reason:n.reason}:{value:n.value,batteryKwh:n.batteryKwh,used:false,reason:'indicatief: meetdefinities onbewezen, wordt niet voor het advies gebruikt'};
  }catch(_){indicative={value:null,used:false,reason:'berekening mislukte'};}
  const snapshot={schema:'predictive-snapshot/1',generatedAt:new Date(now).toISOString(),readOnly:true,
    vehicle:{quality:validation.quality,usableForAdvice:validation.usableForAdvice,layers:Object.fromEntries(Object.entries(validation.layers).map(([k,v])=>[k,v.status])),
      fields:Object.fromEntries(Object.entries(validation.fields).map(([k,v])=>[k,{value:v.value,status:v.status,label:label(v)}])),consistency:validation.consistency,reasons:validation.reasons},
    neededEnergy:{...(need.value===null?{value:null,label:'missing',reason:need.reason}:{value:need.value,label:need.kind==='manual'?'manual':'estimate',basis:need.basis}),indicativeFromVehicle:indicative},
    prices:{health,currentPriceEurKwh:currentPrice(priceEntity),problems:priceProblems,diagnostics:parsed.diagnostics,knownHours:hourly(known).map(h=>({start:new Date(h.t).toISOString(),priceEurKwh:h.p,label:'known'})),
      forecastHours:fc.hours.filter(h=>h.kind==='forecast').map(h=>({start:new Date(h.start).toISOString(),priceEurKwh:h.price,low:h.low,high:h.high,label:'forecast'})),
      partialHours:fc.hours.filter(h=>h.kind==='partial').map(h=>({start:new Date(h.start).toISOString(),knownMinutes:h.knownMinutes,knownPriceEurKwh:h.knownPrice,unknownMinutes:h.unknownMinutes,forecastRemainderPriceEurKwh:h.forecastRemainderPrice??null,label:'partial'})),
      forecastProvenance:{generatedAt:fc.generatedAt===null||fc.generatedAt===undefined?null:new Date(fc.generatedAt).toISOString(),asOf:fc.asOf===null||fc.asOf===undefined?null:new Date(fc.asOf).toISOString()},
      forecastMethod:fc.method||'profiel',weatherEffect:learned?.effect?{windEurPerGw:learned.effect.wind,solarEurPerGw:learned.effect.solar}:null,forecastStatus:fc.status,forecastNotes:fc.notes||[],explanation:fc.explanation||null,horizonHours:fc.horizonHours||0},
    advice,labels:{measurement:'gemeten',estimate:'schatting',manual:'handmatig opgegeven',forecast:'verwachting',known:'bevestigd tarief',missing:'ontbreekt'}};
  // Interne objecten voor het vastleggen van beslisrecords; niet-opsombaar, dus nooit onderdeel van de JSON-uitvoer.
  Object.defineProperty(snapshot,'internals',{value:{forecast:fc,known,departAt},enumerable:false});
  return snapshot;
}
module.exports={buildSnapshot};
