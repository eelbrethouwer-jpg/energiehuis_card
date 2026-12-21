'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {withoutEv,electricityTemperatureInsight}=require('../agent/beta/electricity-temperature.cjs');
const H=3600000,D=24*H,now=Date.parse('2026-12-21T12:00:00Z');
test('stroom gebruikt PV en netbalans en trekt auto af zonder praktijk dubbel te tellen',()=>{
  const map=v=>new Map([[0,v],[H,v]]);
  const r=withoutEv({gridImport:map(3),gridExport:map(1),solar:map(2),ev:new Map([[0,1.5]])});
  assert.equal(r.get(0),2.5);assert.equal(r.has(H),false);
  assert.equal(withoutEv({gridImport:map(1)}),null);
  assert.equal(withoutEv({gridImport:map(0),gridExport:map(2),solar:map(0),ev:map(0)}).size,0);
});
test('temperatuurvergelijking van stroom gebruikt kWh exclusief auto',()=>{
  const consumption=new Map(),temperature=new Map();
  for(let t=now-220*D;t<now;t+=H){
    const age=(now-t)/D,temp=age<8?8:10+7*Math.sin((now-t)/(35*D)*Math.PI*2);
    temperature.set(t,temp);consumption.set(t+H,(4+2*Math.max(0,18-temp))/24*(age<8?.75:1));
  }
  const r=electricityTemperatureInsight({consumption,temperature,now});
  assert.equal(r.status,'ok');assert.ok(r.differencePct< -23&&r.differencePct> -27);assert.ok(r.actualKwh<r.expectedKwh);
});
test('statistieken koppelen alleen bij bevestigde topologie en juiste eenheden',async()=>{
  const {readYearComparison}=require('../agent/beta/year-statistics.cjs');
  const ids=['sensor.i','sensor.e','sensor.s','sensor.v'],calls=[];
  const socket={async request(type,p){
    calls.push(type);
    if(type==='recorder/list_statistic_ids')return ids.map(statistic_id=>({statistic_id,statistics_unit_of_measurement:'kWh'}));
    const id=p.statistic_ids[0],rate=[3,1,2,1.5][ids.indexOf(id)];
    return {[id]:Array.from({length:48},(_,i)=>({start:now-(48-i)*H,sum:i*rate}))};
  }};
  const sources={gridImportKwh:{live:[ids[0]]},gridExportKwh:{live:[ids[1]]}};
  const electricitySources={behindP1:true,solar:{live:[ids[2]]},ev:{live:[ids[3]]}};
  const r=await readYearComparison({socket,now,sources,electricitySources});
  assert.equal(r.comparison.channels.householdNoEvKwh.available,true);
  assert.ok(calls.every(t=>['recorder/list_statistic_ids','recorder/statistics_during_period'].includes(t)));
  const no=await readYearComparison({socket,now,sources,electricitySources:{...electricitySources,behindP1:false}});
  assert.equal(no.comparison.channels.householdNoEvKwh,undefined);
});
