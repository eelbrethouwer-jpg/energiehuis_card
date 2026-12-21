'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {gasTemperatureInsight,dailyRows}=require('../agent/beta/gas-temperature.cjs');
const H=3600000,D=24*H,now=Date.parse('2026-12-21T12:00:00Z');
function data({factor=.8,flat=false,extreme=false}={}){
  const gas=new Map(),temperature=new Map();
  for(let t=now-220*D;t<now;t+=H){
    const age=(now-t)/D,temp=age<8?(extreme?-35:8):10+7*Math.sin((now-t)/(35*D)*Math.PI*2);
    temperature.set(t,temp);
    gas.set(t+H,(flat?2:1+.45*Math.max(0,18-temp))/24*(age<8?factor:1));
  }
  return {gas,temperature,now};
}
test('gas wordt vergeleken met verwacht verbruik bij gemeten temperatuur',()=>{
  const r=gasTemperatureInsight(data());
  assert.equal(r.status,'ok');assert.ok(r.differencePct < -18&&r.differencePct > -22);
  assert.ok(r.actualM3<r.expectedM3);assert.equal(r.automaticAction,false);
});
test('ontbrekende uren, onvoldoende historie en onbekende temperatuur geven geen schijnprecisie',()=>{
  const d=data();d.temperature.delete(now-2*D);
  assert.equal(gasTemperatureInsight(d).status,'insufficient');
  assert.equal(gasTemperatureInsight({gas:new Map(),temperature:new Map(),now}).status,'insufficient');
  assert.equal(gasTemperatureInsight(data({flat:true})).status,'insufficient');
  assert.equal(gasTemperatureInsight(data({extreme:true})).status,'insufficient');
});
test('lokale dagen met wintertijd bevatten 25 uur',()=>{
  const start=Date.parse('2026-10-24T22:00:00Z'),end=Date.parse('2026-10-25T23:00:00Z');
  const gas=new Map(),temperature=new Map();
  for(let t=start;t<end;t+=H){gas.set(t+H,1);temperature.set(t,8);}
  const rows=dailyRows(gas,temperature,end);
  assert.equal(rows.length,1);assert.equal(rows[0].gas,25);assert.ok(Math.abs(rows[0].hdd-10)<1e-8);
});
