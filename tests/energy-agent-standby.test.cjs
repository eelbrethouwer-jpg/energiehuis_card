'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {History,HOUR,QUARTER}=require('../agent/energy/history.cjs');
const {standbyReport,nightLoads}=require('../agent/energy/patterns.cjs');
const {zonedToUtc}=require('../agent/energy/time.cjs');
const {adviceFrom}=require('../agent/intelligence.cjs');
const {backfill}=require('../agent/energy/backfill.cjs');

// Nacht d = lokale datum 1 november 2026 + d (buiten de zomertijdwissel).
const nightStart=d=>zonedToUtc(2026,11,1+d,0,0);
const morning=d=>nightStart(d)+7*HOUR;
// Koelkastachtig patroon: 120 W rust, elk vierde kwartier 200 W, met een paar watt ruis per nacht.
function fill(history,from,to,{extra=()=>0,charger=()=>0,origin=null}={}){
  for(let d=from;d<to;d++)for(let q=0;q<20;q++){
    const at=nightStart(d)+q*QUARTER;
    history.setQuarter('house',at,(q%4===0?200:120)+(d%3)*4+extra(d,q),{origin});
    history.setQuarter('charger',at,charger(d,q));
  }
}
const make=options=>{const h=new History(null);fill(h,0,35,options);return h;};
const result=(history,day)=>({at:new Date(morning(day)).toISOString(),costs:{},patterns:{standby:standbyReport(history,morning(day))}});
const advice=(history,day)=>adviceFrom(result(history,day),{}).filter(a=>a.kind==='standby');

test('een blijvende stijging van 50 W wordt binnen een week gemeld',()=>{
  const step=28,h=make({extra:d=>d>=step?50:0});
  const firstDay=[...Array(7).keys()].map(i=>step+i).find(day=>standbyReport(h,morning(day)).status==='risen');
  assert.equal(firstDay,step+3);
  const report=standbyReport(h,morning(step+6));
  assert.equal(report.status,'risen');
  assert.ok(Math.abs(report.riseW-50)<=8,String(report.riseW));
  const [item]=advice(h,step+6);
  assert.equal(item.slotKey,'standby');
  assert.match(item.reason,/kWh per jaar/);
});
test('gelijk verbruik en een stijging van enkele nachten geven geen melding',()=>{
  assert.equal(standbyReport(make(),morning(34)).status,'stable');
  const short=make({extra:d=>d>=30&&d<33?50:0});
  for(let day=30;day<35;day++)assert.equal(advice(short,day).length,0);
});
test('een nacht waarin de auto laadt telt niet mee',()=>{
  // Onvolledig van de laadpaal gescheiden huisverbruik tijdens het laden: 300 W hoger.
  const h=make({extra:d=>d>=28?300:0,charger:d=>d>=28?11000:0});
  const report=standbyReport(h,morning(34));
  assert.equal(report.nights,0);
  assert.equal(report.status,'insufficient_data');
  assert.equal(advice(h,34).length,0);
  // Eén kwartier laden is genoeg om de hele nacht over te slaan.
  const one=make({charger:(d,q)=>d===34&&q===7?3000:0});
  assert.equal(nightLoads(one,morning(34)).some(n=>n.date==='2026-12-05'),false);
  assert.equal(standbyReport(one,morning(34)).nights,6);
});
test('één laadnacht in de week houdt de melding niet tegen',()=>{
  const h=make({extra:d=>d>=28?50:0,charger:d=>d===30?11000:0});
  assert.equal(standbyReport(h,morning(34)).status,'risen');
});
test('vastgehouden recorderwaarden, lopende nacht en korte historie tellen niet',()=>{
  assert.equal(standbyReport(make({origin:'recorder_held'}),morning(34)).currentW,null);
  const h=make();
  assert.equal(nightLoads(h,nightStart(34)+4*HOUR).at(-1).date,'2026-12-04');
  const short=new History(null);fill(short,0,9,{extra:d=>d>=5?50:0});
  assert.equal(standbyReport(short,morning(8)).status,'insufficient_data');
});
test('een nacht zonder volledige laadpaalmeting telt niet mee',()=>{
  // Laadpaalsensor valt weg tijdens het laden, de huissensor meet door en ligt hoger.
  const h=make({extra:(d,q)=>d>=28&&q>=4?300:0,charger:(d,q)=>d>=28&&q>=4?null:0});
  const report=standbyReport(h,morning(34));
  assert.equal(report.nights,0);
  assert.equal(report.status,'insufficient_data');
  assert.equal(advice(h,34).length,0);
  // Eén ontbrekend kwartier is al genoeg: laden is dan niet uit te sluiten.
  const one=make({charger:(d,q)=>d===34&&q===7?null:0});
  assert.equal(standbyReport(one,morning(34)).nights,6);
  // Een doorgetrokken laadpaalwaarde is geen meting.
  const held=make();held.setQuarter('charger',nightStart(34),0,{origin:'recorder_held'});
  assert.equal(standbyReport(held,morning(34)).nights,6);
});
test('rond middernacht eindigen de weken op de laatst afgeronde nacht',()=>{
  const h=make({extra:d=>d>=28&&d<32?50:0});
  const before=standbyReport(h,nightStart(32)-QUARTER);
  assert.equal(before.status,'risen');
  for(const at of [nightStart(32),nightStart(32)+4*HOUR]){
    const report=standbyReport(h,at);
    assert.equal(report.nights,7);
    assert.equal(report.status,'risen');
    assert.deepEqual(report.weeks,before.weeks);
  }
  assert.equal(standbyReport(h,morning(32)).weeks.at(-1).to,'2026-12-03');
});
test('de gemelde stijging hoort bij het getoonde weekverbruik',()=>{
  const recent=[0,0,0,50,100,100,100];
  const h=make({extra:d=>d>=28?recent[d-28]:0});
  const report=standbyReport(h,morning(34));
  assert.equal(report.status,'risen');
  assert.equal(report.riseW,report.currentW-report.baselineW);
  assert.ok(Math.abs(report.riseW-50)<=8,String(report.riseW));
});
test('later 0 W in hetzelfde kwartier wist gemeten laden niet',()=>{
  const at=nightStart(34)+HOUR+60000,h=make();
  for(const [offset,charger] of [[0,11000],[9*60000,0]])h.record({at:new Date(at+offset).toISOString(),powerW:{charger},readings:{}});
  assert.equal(h.quarters('charger',at-60000,at+QUARTER).values().next().value.value,0);
  assert.equal(nightLoads(h,morning(34)).some(n=>n.date==='2026-12-05'),false);
  assert.equal(standbyReport(h,morning(34)).nights,6);
});
test('een korte laadbeurt uit de recorder telt ook als laden',async()=>{
  const from=nightStart(34),h=make(),states={'sensor.lader':{attributes:{unit_of_measurement:'W'}}};
  const rows=[[0,'0'],[HOUR+60000,'11000'],[HOUR+6*60000,'0']].map(([offset,state])=>({entity_id:'sensor.lader',last_changed:new Date(from+offset).toISOString(),state}));
  await backfill({reader:{history:async()=>[rows]},history:h,config:{entities:{charger:'sensor.lader'}},states,finite:v=>Number(v),now:from+2*HOUR,days:1});
  assert.equal(standbyReport(h,morning(34)).nights,6);
});
