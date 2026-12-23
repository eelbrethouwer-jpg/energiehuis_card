'use strict';
// Voorspelde besparing naast gemeten uitkomst en referentie (direct laden).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {History,HOUR}=require('../agent/energy/history.cjs');
const {evaluateDue,compareSavings}=require('../agent/energy/evaluation.cjs');
const {adviceFrom,savingsSummary}=require('../agent/intelligence.cjs');

const now=Date.parse('2026-12-12T06:00:00Z'),iso=t=>new Date(t).toISOString();
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const outcome=(extra={})=>({followed:'yes',chargedKwh:33,actualCostEur:4,directCostEur:7,estimatedDifferenceEur:3,predictedSavingEur:3.5,predictedInputKwh:33,predictedSolarKwh:0,...extra});
const five=values=>values.map(v=>outcome({estimatedDifferenceEur:v}));
// Acht uur historie: vier dure uren, twee goedkope uren met 7 kW, twee dure uren. Gemeten 14 kWh, direct 5,60, werkelijk 1,40.
function measured(){
  const h=new History(null);
  for(let t=now-8*HOUR;t<now;t+=HOUR){const cheap=t>=now-4*HOUR&&t<now-2*HOUR;for(let q=0;q<4;q++){h.setQuarter('charger',t+q*900000,cheap?7000:0);h.setQuarter('price',t+q*900000,cheap?0.10:0.40);}}
  return h;
}
const plan=(id,kwh,inputKwh,saving,extra={})=>({id,kind:'charge_plan',createdAt:iso(now-8*HOUR),departAt:iso(now),kwh,inputKwh,solarKwh:0,estimatedSavingEur:saving,savingBasis:'simulation',blocks:[{start:iso(now-4*HOUR),end:iso(now-2*HOUR)}],...extra});

test('laadplan legt laadenergie en zonnedeel vooraf vast',()=>{
  const [p]=adviceFrom({at:iso(now),costs:{electricityMonth:null,knownMonthly:null},powerW:{charger:0},chargingPlan:{status:'ready',departAt:iso(now+HOUR),departDate:'2026-12-12',completeHorizon:true,
    sessions:[{kwh:30,feasible:true,costEur:4,directCostEur:7,savingEur:3,gridKwh:30,solarKwh:3,blocks:[{start:iso(now),end:iso(now+HOUR)}]}]}},{});
  assert.equal(p.kind,'charge_plan');assert.equal(p.inputKwh,33);assert.equal(p.solarKwh,3);
});
test('uitkomst bewaart de voorspelling van de best passende sessie en de gemeten referentie',()=>{
  const decisions=[plan('groot',40,44,9),plan('klein',13,14.4,4),plan('later',13,14,99,{createdAt:iso(now-7*HOUR)})];
  const before=JSON.stringify(decisions),[o]=evaluateDue(decisions,[],measured(),now+HOUR);
  assert.equal(o.id,'groot');assert.equal(o.followed,'yes');
  assert.equal(o.predictedSavingEur,4);assert.equal(o.predictedInputKwh,14.4);assert.equal(o.predictedSolarKwh,0);
  assert.equal(JSON.stringify(decisions),before);
  const c=savingsSummary(decisions,[o]).comparison;
  assert.equal(c.sessions,1);assert.equal(c.status,'insufficient_data');
  near(c.predictedSavingEur,4);near(c.measuredSavingEur,4.2);near(c.differenceEur,0.2);near(c.actualCostEur,1.4);near(c.referenceCostEur,5.6);
});
test('plan van vóór deze versie krijgt geen achteraf verzonnen voorspelling',()=>{
  const [o]=evaluateDue([plan('oud',13,undefined,4)],[],measured(),now+HOUR);
  assert.equal('predictedSavingEur' in o,false);
  const c=compareSavings([o]);
  assert.equal(c.sessions,0);assert.deepEqual(c.excluded,{'geen voorspelling vastgelegd':1});
});
test('zonder sessies blijven alle bedragen onbekend, niet nul',()=>{
  const c=compareSavings([]);
  for(const key of ['predictedSavingEur','measuredSavingEur','differenceEur','actualCostEur','referenceCostEur'])assert.equal(c[key],null);
  assert.equal(c.status,'insufficient_data');
});
test('niet-vergelijkbare sessies tellen niet mee en worden met reden gemeld',()=>{
  const c=compareSavings([outcome(),{followed:'unknown'},{followed:'not_charged',chargedKwh:0},outcome({followed:'partly'}),outcome({followed:'no'}),
    outcome({estimatedDifferenceEur:undefined}),outcome({predictedSolarKwh:10}),outcome({predictedSolarKwh:null}),outcome({chargedKwh:10})]);
  assert.equal(c.sessions,1);near(c.measuredSavingEur,3);
  assert.deepEqual(c.excluded,{'te weinig metingen van de laadpaal':1,'niet geladen':1,'plan niet of deels gevolgd':2,'gemeten prijzen onvolledig':1,'plan rekende met zonnestroom':1,'geen voorspelling vastgelegd':1,'andere hoeveelheid geladen dan gepland':1});
});
test('conclusie volgt de metingen, niet de voorspelling',()=>{
  assert.equal(compareSavings(five([3,3,3,3])).status,'insufficient_data');
  assert.equal(compareSavings(five([3,2.5,3.5,3,2.8])).status,'supported');
  assert.equal(compareSavings(five([10,-6,1,-3,2])).status,'unclear');
  assert.equal(compareSavings(five([-1,-1.2,-0.8,-1,-1])).status,'not_supported');
  assert.equal(compareSavings(five([0,0,0,0,0])).status,'not_supported');
});
test('verliezen tellen mee en er is nooit een bewezen besparing',()=>{
  const s=savingsSummary([],five([3,3,3,3,-2]));
  near(s.comparison.measuredSavingEur,10);
  assert.equal(s.verifiedSavingEur,null);assert.equal(s.verifiedCount,0);
  assert.match(s.comparison.note,/berekend, niet gemeten/);
});
