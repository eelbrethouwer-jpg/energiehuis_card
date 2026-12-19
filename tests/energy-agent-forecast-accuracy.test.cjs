'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {trackAccuracy}=require('../agent/energy/forecast.cjs');
const now=Date.parse('2027-01-03T12:00:00Z');
const history={data:{months:{'2026-12':{electricityMonth:80,electricityMonthAt:'2026-12-31T22:30:00Z',gasMonth:20,gasMonthAt:'2026-12-31T22:30:00Z'}}}};
test('recorded forecasts compared with complete month readings',()=>{
 const memory={forecasts:{'2026-12':{forecastEur:120,complete:true,components:['electricity','gas'],fixedEur:10,rangeEur:[100,140]}}};
 const [r]=trackAccuracy(memory,{},history,now,'2027-01');
 assert.equal(r.actualEur,110);assert.equal(r.errorEur,10);assert.equal(r.absoluteErrorEur,10);
 assert.equal(r.withinRange,true);assert.ok(Math.abs(r.errorPercent-1000/110)<1e-8);
});
test('partial readings do not produce accuracy scores',()=>{
 const memory={forecasts:{'2026-12':{forecastEur:120,complete:true,components:['electricity','gas']}}};
 const [r]=trackAccuracy(memory,{}, {data:{months:{'2026-12':{electricityMonth:80,electricityMonthAt:'2026-12-20T12:00:00Z'}}}},now,'2027-01');
 assert.equal(r.realisation,'partial');assert.equal(r.actualEur,undefined);assert.equal(r.errorEur,undefined);
});
test('no historical forecasts are invented',()=>{
 assert.deepEqual(trackAccuracy({}, {},history,now,'2027-01'),[]);
});
test('zero actual has no percentage error',()=>{
 const memory={forecasts:{'2026-12':{forecastEur:10,complete:true,components:['electricity']}}};
 const h={data:{months:{'2026-12':{electricityMonth:0,electricityMonthAt:'2026-12-31T22:30:00Z'}}}};
 assert.equal(trackAccuracy(memory,{},h,now,'2027-01')[0].errorPercent,null);
});
