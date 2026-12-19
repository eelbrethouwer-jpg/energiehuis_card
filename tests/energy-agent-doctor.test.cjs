'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { inspect, diagnose, expectedUnit } = require('../agent/doctor.cjs');
const now = Date.parse('2026-12-19T12:00:00Z');
const config = {
  homeAssistantUrl: 'http://127.0.0.1:8123',
  sensorMaxAgeMinutes: 30,
  entities: {net:'sensor.net',solar:'sensor.solar',charger:'sensor.charger',price:'sensor.price',practice:''}
};
function state(id, unit, value = '12', timestamp = now) {
  return {entity_id:id, state:value, attributes:{unit_of_measurement:unit},last_updated:new Date(timestamp).toISOString()};
}
function sample() {
  return Object.fromEntries([
    state('sensor.net','W','-1200'),state('sensor.solar','kW'),state('sensor.charger','W'),
    state('sensor.price','€/kWh')
  ].map(s => [s.entity_id,s]));
}
test('core sources accept valid power units, optional missing source stays visible', () => {
  const report = inspect(sample(),config,now);
  assert.equal(report.coreReady,true);
  assert.equal(report.checks.find(c=>c.source==='practice').status,'not_configured');
  assert.equal(JSON.stringify(report).includes('-1200'),false);
});
test('missing, unavailable, stale and incorrect units block core readiness', () => {
  const s=sample();
  delete s['sensor.net'];
  s['sensor.solar'].state='unavailable';
  s['sensor.charger']=state('sensor.charger','W','1',now-31*60000);
  s['sensor.price'].attributes.unit_of_measurement='€/MWh';
  const report=inspect(s,config,now);
  assert.equal(report.coreReady,false);
  assert.deepEqual(report.checks.slice(0,4).map(c=>c.status),['missing','unavailable','stale','unit_check']);
});
test('future timestamps are rejected and unknown units are not guessed', () => {
  const s=sample();s['sensor.net']=state('sensor.net','W','1',now+120000);
  assert.equal(inspect(s,config,now).checks[0].status,'stale');
  assert.equal(expectedUnit('net',null),false);
  assert.equal(expectedUnit('custom','unknown'),null);
});
test('diagnostic uses only authenticated GET against HA and does not expose token', async t => {
  const calls=[];
  const server=http.createServer((req,res)=>{
    calls.push({method:req.method,url:req.url,auth:req.headers.authorization});
    res.setHeader('content-type','application/json');res.end(JSON.stringify(Object.values(sample())));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const report=await diagnose({...config,homeAssistantUrl:'http://127.0.0.1:'+server.address().port},'test-secret',{now});
  assert.equal(report.coreReady,true);
  assert.deepEqual(calls,[{method:'GET',url:'/api/states',auth:'Bearer test-secret'}]);
  assert.equal(JSON.stringify(report).includes('test-secret'),false);
});
test('invalid configuration and missing token fail without network requests', async () => {
  await assert.rejects(diagnose({...config,features:{deviceControl:true}},'secret'));
  await assert.rejects(diagnose(config,''));
});
test('redirects are not followed',async t=>{
  let calls=0;
  const server=http.createServer((req,res)=>{calls++;res.writeHead(302,{location:'/other'});res.end();});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  await assert.rejects(diagnose({...config,homeAssistantUrl:'http://127.0.0.1:'+server.address().port},'secret'));
  assert.equal(calls,1);
});
