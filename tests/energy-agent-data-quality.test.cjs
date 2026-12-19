'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {analyze}=require('../agent/lib.cjs');
const now=Date.parse('2026-12-19T12:00:00Z');
const config={sensorMaxAgeMinutes:30,entities:{net:'sensor.net',solar:'sensor.solar'},fixedMonthlyEur:0,monthlyTargetEur:200};
const state=(value,unit,at='2026-12-19T12:00:00Z')=>({state:value,attributes:{unit_of_measurement:unit},last_updated:at});
test('missing and stale sources explain uncertainty without substituting zero',()=>{
 const r=analyze({'sensor.net':state('100','W','2026-12-19T10:00:00Z')},config,now);
 assert.equal(r.powerW.net,null);assert.equal(r.powerW.solar,null);
 assert.deepEqual(r.observations.filter(o=>o.kind==='data_quality').map(o=>o.reason),['stale','missing']);
 assert.ok(r.observations.every(o=>o.message&&o.uncertainty));
});
test('unsupported units are reported and excluded',()=>{
 const r=analyze({'sensor.net':state('2','kWh'),'sensor.solar':state('1','kW')},config,now);
 assert.equal(r.powerW.net,null);assert.equal(r.powerW.solar,1000);
 assert.equal(r.observations[0].reason,'unsupported_unit');
});
test('healthy measurements have no quality warnings',()=>{
 const r=analyze({'sensor.net':state('100','W'),'sensor.solar':state('1','kW')},config,now);
 assert.equal(r.observations.filter(o=>o.kind==='data_quality').length,0);
});
