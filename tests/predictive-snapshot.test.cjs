// Uitsluitend synthetische fixtures: de koppeling tussen validator, EV-engine, prijsverwachting en adviseur.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {buildSnapshot}=require('../agent/predictive/snapshot.cjs');
const F=require('../agent/predictive/price-forecast.cjs');
const {localParts}=require('../agent/energy/time.cjs');
const H=3600e3,DAY=24*H;
const NOW=Date.parse('2026-12-19T14:00:00Z'),iso=ms=>new Date(ms).toISOString();
const shape=t=>{const l=localParts(t);return (F.dayType(t)==='offday'?0.12:0.18)+(l.hour>=17&&l.hour<=20?0.08:0);};
const history=Array.from({length:28*24},(_,i)=>({t:NOW-28*DAY+i*H,p:shape(NOW-28*DAY+i*H)}));
// Prijssensor in de vorm van de bestaande kaart: attributen.forecast met kwartier-/uurvakken, 12 uur bekend.
const priceEntity=(over={})=>({state:'0.31',last_reported:iso(NOW-60000),attributes:{unit_of_measurement:'EUR/kWh',forecast:Array.from({length:12},(_,i)=>({datetime:iso(Math.ceil(NOW/H)*H+i*H),price:0.31}))},...over});
const vehicle=(over={})=>({times:{lastContact:iso(NOW-H),portalFile:iso(NOW-0.9*H),receipt:iso(NOW-0.8*H)},
  fields:{socPct:{value:40,measuredAt:iso(NOW-H)},capacityKwh:{value:60,measuredAt:iso(NOW-H)},targetPct:{value:80,measuredAt:iso(NOW-H)}},...over});
const settings={departureTime:'07:00',maxChargeKw:11,efficiency:0.9,definitionsProven:true,priceMaxAgeMinutes:120};
const snap=(over={})=>buildSnapshot({now:NOW,vehicle:vehicle(),priceEntity:priceEntity(),history,settings,...over});

test('alles gezond: advies met bekende en verwachte prijzen, duidelijk gelabeld', () => {
  const s=snap();
  assert.equal(s.schema,'predictive-snapshot/1');assert.equal(s.readOnly,true);assert.equal(s.vehicle.usableForAdvice,true);
  assert.equal(s.neededEnergy.label,'estimate');assert.ok(s.prices.knownHours.length>=10&&s.prices.knownHours.every(h=>h.label==='known'));
  assert.ok(s.prices.forecastHours.length>0&&s.prices.forecastHours.every(h=>h.label==='forecast'&&h.low<=h.high));
  assert.ok(['NOW_OR_KNOWN_WINDOW','WAIT_AND_RECHECK'].includes(s.advice.outcome));assert.equal(s.advice.automaticAction,false);
});
test('onbetrouwbare voertuigdata: UNCERTAIN en geen uitsteladvies', () => {
  const old=vehicle({times:{lastContact:iso(NOW-40*H),portalFile:iso(NOW-0.1*H),receipt:iso(NOW-0.1*H)}});
  const s=snap({vehicle:old});assert.equal(s.vehicle.usableForAdvice,false);assert.equal(s.advice.outcome,'UNCERTAIN');assert.equal(s.neededEnergy.label,'missing');assert.equal(s.neededEnergy.value,null);
});
test('onbewezen meetdefinities: geen laadenergie, geen advies', () => {
  const s=snap({settings:{...settings,definitionsProven:false}});assert.equal(s.neededEnergy.value,null);assert.equal(s.advice.outcome,'UNCERTAIN');
});
test('ontbrekende of verouderde prijssensor: geen bekende prijzen, geen advies, geen verzonnen waarden', () => {
  for(const entity of [null,priceEntity({state:'unavailable'}),priceEntity({last_reported:iso(NOW-5*H)})]){
    const s=snap({priceEntity:entity});assert.equal(s.prices.knownHours.length,0);assert.equal(s.advice.outcome,'UNCERTAIN');
  }
});
test('geen historie: alleen bekende prijzen, bestaand gedrag (bekend venster) en geen verwachting', () => {
  const s=snap({history:[]});assert.equal(s.prices.forecastHours.length,0);assert.notEqual(s.advice.outcome,'WAIT_AND_RECHECK');
});
test('onbekende vertrektijd of laadvermogen: UNCERTAIN', () => {
  assert.equal(snap({settings:{...settings,departureTime:undefined}}).advice.outcome,'UNCERTAIN');
  assert.equal(snap({settings:{...settings,maxChargeKw:undefined}}).advice.outcome,'UNCERTAIN');
});
test('de koppeling bevat geen schrijfacties of servicecalls', () => {
  assert.doesNotMatch(fs.readFileSync(`${__dirname}/../agent/predictive/snapshot.cjs`,'utf8'),/require\((['"])(node:)?(fs|http|https|net|child_process)\1\)|callService|call_service|fetch\(|writeFile/);
  const before=JSON.stringify(vehicle());snap();assert.equal(JSON.stringify(vehicle()),before,'invoer wordt niet gewijzigd');
});
