'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {estimateCosts,compareCharging}=require('../agent/planning.cjs');
const now='2026-12-12T10:00:00Z';
const slots=[0,1,2,3].map((h)=>({start:new Date(Date.parse(now)+h*3600000).toISOString(),durationMinutes:60,priceEurKwh:[0.5,-0.1,0.2,0.4][h],solarKw:[0,0,2,0][h],availableKw:4}));
const input={now,departAt:'2026-12-12T14:00:00Z',neededKwh:6,maxChargeKw:4,efficiency:0.9,exportOpportunityEurKwh:0.05,slots,existingScheduleStarts:[slots[0].start,slots[1].start]};
test('full-session comparison includes five strategies and negative prices',()=>{
  const result=compareCharging(input);
  assert.equal(result.kind,'simulation');
  assert.deepEqual(Object.keys(result.strategies),['direct','cheapest','solar','combined','existing']);
  assert.equal(result.strategies.cheapest.feasible,true);
  assert.equal(result.strategies.combined.feasible,true);
  assert.ok(result.strategies.cheapest.costEur<result.strategies.direct.costEur);
  assert.ok(['cheapest','combined'].includes(result.chosen));
  assert.ok(result.expectedSavingEur>0);
});
test('capacity shortage remains visible and no strategy is selected',()=>{
  const result=compareCharging({...input,neededKwh:30});
  assert.equal(result.chosen,null);
  assert.equal(result.expectedSavingEur,null);
  assert.ok(result.strategies.direct.shortfallKwh>0);
});
test('invalid, overlapping and unavailable prices fail closed',()=>{
  assert.throws(()=>compareCharging({...input,slots:[{...slots[0],priceEurKwh:'unavailable'}]}),/Invalid slot/);
  assert.throws(()=>compareCharging({...input,slots:[slots[0],slots[0]]}),/Duplicate/);
  assert.throws(()=>compareCharging({...input,slots:[slots[0],{...slots[1],start:'2026-12-12T10:30:00Z'}]}),/Overlapping/);
  assert.throws(()=>compareCharging({...input,efficiency:1.1}),/Invalid charging/);
});
test('monthly estimate respects Amsterdam date and labels uncertainty',()=>{
  const result=estimateCosts({electricityMonth:80,gasMonth:40,fixedMonthly:20,target:200,asOf:Date.parse('2026-12-12T10:00:00Z')});
  assert.equal(result.quality,'indicative');
  assert.ok(result.rangeEur[0]<result.monthlyForecast&&result.monthlyForecast<result.rangeEur[1]);
  assert.equal(estimateCosts({electricityMonth:null,gasMonth:20,asOf:Date.parse(now)}).quality,'insufficient_data');
  assert.equal(estimateCosts({electricityMonth:10,gasMonth:20,asOf:Date.parse('2026-12-02T10:00:00Z')}).quality,'insufficient_history');
});
