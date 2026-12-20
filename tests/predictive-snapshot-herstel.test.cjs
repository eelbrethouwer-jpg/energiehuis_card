'use strict';
// Herstelronde r2: de samenstelling gebruikt de herstelde A- en B-modules. Uitsluitend synthetische fixtures; read-only.
const test=require('node:test');
const assert=require('node:assert/strict');
const {buildSnapshot}=require('../agent/predictive/snapshot.cjs');
const F=require('../agent/predictive/price-forecast.cjs');
const E=require('../agent/predictive/forecast-evaluation.cjs');
const {localParts}=require('../agent/energy/time.cjs');
const H=3600e3,DAY=24*H,NOW=Date.parse('2026-12-19T14:00:00Z'),iso=ms=>new Date(ms).toISOString();
const shape=t=>{const l=localParts(t);return (F.dayType(t)==='offday'?0.12:0.18)+(l.hour>=17&&l.hour<=20?0.08:0);};
const history=Array.from({length:28*24},(_,i)=>({t:NOW-28*DAY+i*H,p:shape(NOW-28*DAY+i*H)}));
const entity=(rows,over={})=>({state:'0.31',last_reported:iso(NOW-60000),attributes:{unit_of_measurement:'EUR/kWh',forecast:rows},...over});
const quarters=(n,price=0.31,from=NOW)=>Array.from({length:n},(_,i)=>({datetime:iso(from+i*900000),price}));
const vehicle=(o={})=>({times:{lastContact:iso(NOW-H),portalFile:iso(NOW-0.9*H),receipt:iso(NOW-0.8*H)},fields:{socPct:{value:40,measuredAt:iso(NOW-1.5*H)},capacityKwh:{value:60,measuredAt:iso(NOW-1.5*H)},targetPct:{value:80,measuredAt:iso(NOW-1.5*H)}},...o});
const settings={departureTime:'07:00',maxChargeKw:11,efficiency:0.9,definitionsProven:true};
const snap=(o={})=>buildSnapshot({now:NOW,vehicle:vehicle(),priceEntity:entity(quarters(11*4+3)),history,settings,...o});   // bekend tot 25 min voor een heel uur: gedeeltelijk bekend eind

test('gedeeltelijk bekend uur: bevestigd deel gelabeld, resterende deel is verwachting en nooit bevestigd', () => {
  const s=snap();
  assert.equal(s.prices.partialHours.length,1);const p=s.prices.partialHours[0];assert.equal(p.knownMinutes,45);assert.ok(p.forecastRemainderPriceEurKwh!==null);assert.equal(p.label,'partial');
  assert.ok(s.prices.knownHours.every(h=>h.label==='known'));assert.ok(!s.prices.knownHours.some(h=>h.start===p.start),'een gedeeltelijk uur is geen bevestigd uur');
  assert.ok(s.prices.forecastProvenance.generatedAt===iso(NOW)&&s.prices.forecastProvenance.asOf===iso(NOW));
});
test('verstreken of ongeldige nextKnownPriceAt geeft in de samenstelling nooit een wachtadvies op basis van publicatie', () => {
  const short=entity(quarters(8));
  for(const n of [NOW-H,NaN,null,'later'])assert.notEqual(snap({priceEntity:short,history:[],nextKnownPriceAt:n}).advice.basis,'known_prices_pending');
  assert.equal(snap({priceEntity:short,history:[],nextKnownPriceAt:NOW+2*H}).advice.basis,'known_prices_pending');
});
test('tegenstrijdige chronologie van dezelfde keten maakt de voertuigdata onbruikbaar: UNCERTAIN', () => {
  const v=vehicle({times:{lastContact:iso(NOW-2*H),portalFile:iso(NOW-0.9*H),receipt:iso(NOW-0.8*H)},fields:{socPct:{value:40,measuredAt:iso(NOW-0.2*H)},capacityKwh:{value:60,measuredAt:iso(NOW-1.5*H)},targetPct:{value:80,measuredAt:iso(NOW-1.5*H)}}});
  assert.equal(snap({vehicle:v}).vehicle.usableForAdvice,true,'zonder verklaarde keten wordt niets aangenomen');
  const claimed=snap({vehicle:v,settings:{...settings,fieldsFromVehicleReport:true}});assert.equal(claimed.vehicle.usableForAdvice,false);assert.equal(claimed.advice.outcome,'UNCERTAIN');
});
test('de samenstelling levert beslisrecords met provenance en zonder schrijfacties', () => {
  const s=snap(),f=F.forecast({known:[],history,now:NOW});
  const rec=E.snapshotDecision({id:'x',decidedAt:NOW,advice:s.advice,forecast:f});assert.ok(Object.isFrozen(rec));assert.equal(s.readOnly,true);assert.equal(s.advice.automaticAction,false);
  assert.equal(s.advice.asOf,NOW);
});
