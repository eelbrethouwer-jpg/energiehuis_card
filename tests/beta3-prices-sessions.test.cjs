'use strict';
// Energy Agent Beta 0.5.0-beta.3: Zonneplan-prijsverwerking, sessies van 30/40 kWh met drie uitkomsten, indicatieve voertuigberekening. Synthetische fixtures in de structuur van de Energiehuis-kaart.
const test=require('node:test');
const assert=require('node:assert/strict');
const {parseTariffs,currentPrice,parseTime}=require('../agent/predictive/zonneplan-prices.cjs');
const A=require('../agent/predictive/charging-advisor.cjs');
const {buildSnapshot}=require('../agent/predictive/snapshot.cjs');
const H=3600e3,Q=900000,NOW=Date.parse('2026-12-20T10:20:00Z'),iso=ms=>new Date(ms).toISOString();
const hourly=(n,f=i=>2400000+i*10000,key='electricity_price',from=Date.parse('2026-12-20T00:00:00Z'))=>Array.from({length:n},(_,i)=>({datetime:iso(from+i*H),[key]:f(i),tariff_group:'normal'}));
const sensor=(attrs,state='2476700',extra={})=>({state,last_reported:iso(NOW-60000),last_updated:iso(NOW-60000),attributes:{unit_of_measurement:'EUR/kWh',...attrs},...extra});

test('Zonneplan-structuur: prijzen in 1e-7 euro worden zoals in de kaart omgerekend en leveren bekende uren op', () => {
  const r=parseTariffs(sensor({forecast:hourly(48)}),NOW);
  assert.ok(r.slots.length>=37);assert.equal(r.problems.length,0);assert.equal(r.diagnostics.scale.e7,48);assert.equal(r.diagnostics.stepMinutes,60);
  assert.ok(Math.abs(r.slots[1].priceEurKwh-0.251)<1e-9);assert.equal(r.slots[0].start,NOW,'het lopende uur wordt ingekort');assert.equal(r.slots[0].durationMinutes,40);
  assert.equal(currentPrice({state:'2476700',attributes:{}}),0.24767);assert.equal(currentPrice({state:'0.2477',attributes:{}}),0.2477);assert.equal(currentPrice({state:'24,5',attributes:{unit_of_measurement:'ct/kWh'}}),0.245);
});
test('alle veldnamen van de kaart worden herkend (start_date/start/datetime, price/price_tax_included/tariff/value), ook kwartierprijzen', () => {
  for(const [tk,pk] of [['datetime','electricity_price'],['start','price'],['start_date','price_tax_included'],['from','tariff'],['time','value']]){
    const items=Array.from({length:8},(_,i)=>({[tk]:iso(Date.parse('2026-12-20T11:00:00Z')+i*Q),[pk]:0.2+i*0.01}));
    const r=parseTariffs(sensor({forecast:items},'0.22'),NOW);assert.equal(r.slots.length,8,tk+'/'+pk);assert.equal(r.diagnostics.stepMinutes,15);assert.equal(r.slots[0].durationMinutes,15);
  }
  const alt=parseTariffs(sensor({raw_today:hourly(6,i=>0.2,'price'),raw_tomorrow:hourly(6,i=>0.3,'price',Date.parse('2026-12-21T00:00:00Z'))},'0.2'),NOW);assert.ok(alt.slots.some(s=>s.priceEurKwh===0.3));
});
test('eenheden MWh en cent en tijdzones: tijd zonder zone is Nederlandse tijd, met Z/offset absoluut', () => {
  const mwh={state:'250',last_reported:iso(NOW),attributes:{unit_of_measurement:'EUR/MWh',forecast:hourly(4,()=>250,'price',NOW+H)}};assert.ok(Math.abs(parseTariffs(mwh,NOW).slots[1].priceEurKwh-0.25)<1e-9);
  const ct={state:'25',attributes:{unit_of_measurement:'ct/kWh',forecast:hourly(4,()=>25,'price',NOW+H)}};assert.ok(Math.abs(parseTariffs(ct,NOW).slots[1].priceEurKwh-0.25)<1e-9);
  assert.equal(parseTime('2026-12-20T12:00:00'),Date.parse('2026-12-20T11:00:00Z'),'winter: NL = UTC+1');assert.equal(parseTime('2026-07-01T12:00:00'),Date.parse('2026-07-01T10:00:00Z'),'zomer: NL = UTC+2');
  assert.equal(parseTime('2026-12-20T12:00:00+01:00'),Date.parse('2026-12-20T11:00:00Z'));assert.equal(parseTime('onzin'),null);
});
test('geldige nulprijzen en negatieve prijzen blijven bestaan; ongeldige worden geweigerd en geteld', () => {
  const items=[{datetime:iso(NOW+H),price:0},{datetime:iso(NOW+2*H),price:-0.03},{datetime:iso(NOW+3*H),price:null},{datetime:iso(NOW+4*H),price:'abc'},{datetime:'kapot',price:0.2},{datetime:iso(NOW+5*H),price:0.2}];
  const r=parseTariffs(sensor({forecast:items},'0.2'),NOW);assert.deepEqual(r.slots.map(s=>s.priceEurKwh),[0,-0.03,0.2]);assert.equal(r.diagnostics.rejected.no_price,2);assert.equal(r.diagnostics.rejected.no_time,1);
});
test('"sensor actueel maar geen prijzen": elke oorzaak geeft een concrete uitleg', () => {
  const code=(e)=>parseTariffs(e,NOW).problems.map(p=>p.code);
  assert.deepEqual(code(null),['entity_missing']);assert.deepEqual(code(sensor({})),['no_forecast_attribute']);assert.deepEqual(code(sensor({forecast:[]})),['forecast_empty']);
  assert.deepEqual(code(sensor({forecast:[{foo:1},{bar:2}]})),['no_parsable_items']);assert.deepEqual(code(sensor({forecast:hourly(3,()=>1e10)})),['no_parsable_items'],'buiten het aannemelijke bereik');
  assert.deepEqual(code(sensor({forecast:hourly(5,()=>2400000,'electricity_price',NOW-10*H)})),['all_in_past']);assert.deepEqual(code(sensor({forecast:[{datetime:iso(NOW+H),price:0.2}]})),['single_item_no_step']);
  assert.match(parseTariffs(sensor({forecast:[{foo:1}]}),NOW).problems[0].uitleg,/Voorbeeld/);
});
test('tegenstrijdige dubbele tijdstippen vervallen; identieke dubbelen tellen één keer', () => {
  const dup=[{datetime:iso(NOW+H),price:0.2},{datetime:iso(NOW+H),price:0.2},{datetime:iso(NOW+2*H),price:0.2},{datetime:iso(NOW+2*H),price:0.9},{datetime:iso(NOW+3*H),price:0.3},{datetime:iso(NOW+4*H),price:0.3},{datetime:iso(NOW+5*H),price:0.4}];
  const r=parseTariffs(sensor({forecast:dup},'0.2'),NOW);assert.equal(r.diagnostics.rejected.conflict,1);assert.deepEqual(r.slots.map(s=>s.priceEurKwh),[0.2,0.3,0.3,0.4]);assert.equal(r.slots[0].durationMinutes,60);
});

const base=(o={})=>({now:NOW,departAt:Date.parse('2026-12-21T07:00:00Z'),maxChargeKw:11,known:parseTariffs(sensor({forecast:hourly(48)}),NOW).slots,...o});
test('sessies: haalbaar met kosten en laadvenster, onhaalbaar bij te weinig tijd, niet te beoordelen bij ontbrekende gegevens', () => {
  const ok=A.planSessions(base());
  for(const k of [30,40]){assert.equal(ok[k].status,'feasible');assert.ok(ok[k].costEur>0&&ok[k].blocks.length);assert.ok(Math.abs(ok[k].avgEurKwh-ok[k].costEur/k)<1e-9);}
  const few=A.planSessions(base({departAt:NOW+3*H}));assert.equal(few[30].status,'infeasible');assert.match(few[30].reason,/Onhaalbaar.*uur/);assert.equal(few[30].reasonCode,'too_little_time');
  const slow=A.planSessions(base({maxChargeKw:3.7,departAt:NOW+8*H}));assert.equal(slow[40].status,'infeasible');assert.equal(slow[30].status,'infeasible');
  const none=A.planSessions(base({known:[],priceProblems:[{uitleg:'De prijslijst van de sensor is leeg.'}]}));assert.equal(none[30].status,'not_assessable');assert.match(none[30].reason,/Niet te beoordelen.*prijslijst/);
  assert.equal(A.planSessions(base({maxChargeKw:undefined}))[30].status,'not_assessable');assert.equal(A.planSessions(base({departAt:undefined}))[30].status,'not_assessable');
  const part=A.planSessions(base({known:parseTariffs(sensor({forecast:hourly(13)}),NOW).slots}));      // prijzen lopen maar tot 13:00 UTC (2,7 uur), vertrek is morgen 07:00
  assert.equal(part[40].status,'not_assessable');assert.equal(part[40].reasonCode,'prices_incomplete');
});
test('een sessie die binnen de bekende prijzen past is haalbaar, ook als de prijzen niet tot het vertrek lopen (met melding)', () => {
  const r=A.planSessions(base({known:parseTariffs(sensor({forecast:hourly(20)}),NOW).slots}));assert.equal(r[30].status,'feasible');assert.equal(r[30].complete,false);assert.match(r[30].note,/later kan het nog goedkoper/);
});
test('sessies worden ook getoond als de voertuigdata onbetrouwbaar zijn (onafhankelijk van de auto)', () => {
  const a=A.advise({now:NOW,departAt:Date.parse('2026-12-21T07:00:00Z'),vehicle:{usable:false,neededGridKwh:null},maxChargeKw:11,known:base().known});
  assert.equal(a.outcome,'UNCERTAIN');assert.equal(a.reasonCode,'need_unknown');assert.equal(a.sessions[30].status,'feasible');assert.equal(a.sessions[40].status,'feasible');
});
test('samenstelling: actuele sensor met onleesbare lijst geeft UNCERTAIN met uitleg; leesbare Zonneplan-lijst geeft prijzen en haalbare sessies', () => {
  const S=(entity,over={})=>buildSnapshot({now:NOW,vehicle:{fields:{},times:{}},priceEntity:entity,history:[],settings:{departureTime:'07:00',maxChargeKw:11,manualNeededKwh:30,...over}});
  const bad=S(sensor({forecast:[{x:1}]},'0.2'));assert.equal(bad.advice.outcome,'UNCERTAIN');assert.equal(bad.advice.reasonCode,'prices_missing');assert.equal(bad.prices.health.ok,true,'de sensor zelf is actueel');assert.ok(bad.prices.problems.length>0);assert.equal(bad.advice.sessions[30].status,'not_assessable');
  const good=S(sensor({forecast:hourly(48)}));assert.ok(good.prices.knownHours.length>=24);assert.equal(good.advice.sessions[30].status,'feasible');assert.ok(['NOW_OR_KNOWN_WINDOW','WAIT_AND_RECHECK'].includes(good.advice.outcome));
  const stale=S(sensor({forecast:hourly(48)},'0.2',{last_reported:iso(NOW-9*H),last_updated:iso(NOW-9*H)}));assert.equal(stale.prices.knownHours.length,0);assert.match(stale.prices.problems[0].uitleg,/ouder dan/);
});
test('indicatieve laadbehoefte uit de auto wordt getoond maar NIET gebruikt zolang de definities onbewezen zijn', () => {
  const f=(v)=>({value:v,measuredAt:iso(NOW-H)}),vehicle={fields:{socPct:f(40),capacityKwh:f(60),targetPct:f(80)},times:{lastContact:iso(NOW-H),portalFile:iso(NOW-0.9*H),receipt:iso(NOW-0.8*H)}};
  const s=buildSnapshot({now:NOW,vehicle,priceEntity:sensor({forecast:hourly(48)}),history:[],settings:{departureTime:'07:00',maxChargeKw:11,efficiency:0.9,definitionsProven:false}});
  assert.equal(s.neededEnergy.value,null,'niet gebruikt voor het advies');assert.ok(s.neededEnergy.indicativeFromVehicle.value>20&&s.neededEnergy.indicativeFromVehicle.used===false);assert.equal(s.advice.outcome,'UNCERTAIN');
  const m=buildSnapshot({now:NOW,vehicle,priceEntity:sensor({forecast:hourly(48)}),history:[],settings:{departureTime:'07:00',maxChargeKw:11,efficiency:0.9,manualNeededKwh:30}});assert.equal(m.neededEnergy.label,'manual');assert.equal(m.neededEnergy.value,30);
});
