'use strict';
// Regressietests ENERGY-05 t/m 08 (review 13-12-2026).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {historyForecast,trackAccuracy}=require('../agent/energy/forecast.cjs');
const {estimateCosts}=require('../agent/planning.cjs');
const {nextLocalTime,zonedToUtc}=require('../agent/energy/time.cjs');
const {priceSlots}=require('../agent/energy/prices.cjs');
const {planSessions}=require('../agent/energy/charging.cjs');
const {History}=require('../agent/energy/history.cjs');
const {analyze,validateConfig}=require('../agent/lib.cjs');

const HOUR=3600000,DAY=86400000,iso=t=>new Date(t).toISOString();
const at=(y,m,d,h=0,min=0)=>zonedToUtc(y,m,d,h,min);
const close=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,`${a} != ${b}`);
const daily=value=>({completeDays:()=>Array.from({length:14},()=>({value}))});
const forecast=(now,costs,extra={})=>historyForecast({history:daily(4),costs,now,target:200,...extra});

test('ENERGY-05 the rest of today counts: 00:01 and 23:59 differ by about one day',()=>{
  const costs={electricityMonth:40,gasMonth:0};
  const early=forecast(at(2026,6,10,0,1),costs),late=forecast(at(2026,6,10,23,59),costs);
  close(early.monthlyForecast,40+4*(20+1-1/1440),1e-3);
  close(early.monthlyForecast-late.monthlyForecast,4,0.01);
});
test('ENERGY-05 gas is extrapolated over elapsed time and not from the first hours of a month',()=>{
  const half=forecast(at(2026,6,16,0,0),{electricityMonth:60,gasMonth:30});
  close(half.monthlyForecast,60+4*15+60);
  const first=forecast(at(2026,6,1,0,1),{electricityMonth:0.1,gasMonth:2});
  assert.equal(first.quality,'lower_bound');assert.ok(first.monthlyForecast<200,String(first.monthlyForecast));
  assert.ok(first.missing.includes('gas'));
});
test('ENERGY-05 month lengths, leap February, negative costs, missing gas and fixed costs are explicit',()=>{
  for(const [y,m,days] of [[2028,2,29],[2026,2,28],[2026,4,30],[2026,12,31]]){
    const result=forecast(at(y,m,1,0,0),{electricityMonth:0,gasMonth:0},{fixedMonthly:20});
    close(result.monthlyForecast,4*days+20,1e-3);
    close(forecast(at(y,m,days,23,59),{electricityMonth:100,gasMonth:0}).monthlyForecast,100,0.02);
  }
  const noGas=forecast(at(2026,6,10,12),{electricityMonth:40,gasMonth:null});
  assert.equal(noGas.quality,'lower_bound');assert.deepEqual(noGas.missing,['gas']);assert.equal(noGas.status,'unknown');
  const fixed={electricityMonth:40,gasMonth:0};
  close(forecast(at(2026,6,16),fixed,{fixedMonthly:30}).monthlyForecast-forecast(at(2026,6,16),fixed,{fixedMonthly:30,fixedIncluded:true}).monthlyForecast,30);
  assert.ok(historyForecast({history:daily(-1),costs:{electricityMonth:-10,gasMonth:0},now:at(2026,7,16),target:200}).monthlyForecast<0);
  assert.equal(historyForecast({history:{completeDays:()=>[]},costs:{electricityMonth:10},now:at(2026,6,16),target:200}).quality,'insufficient_history');
  assert.equal(noGas.period,'month');assert.ok(noGas.limitations.some(x=>/seizoen/i.test(x)));
});
test('ENERGY-05 fixed costs are not counted twice and the linear indication uses elapsed time',()=>{
  const config=validateConfig({homeAssistantUrl:'http://ha',entities:{electricityCostMonth:'sensor.e'},fixedMonthlyEur:25,fixedCostsIncludedInSensors:true});
  const now=at(2026,6,10,12);
  const result=analyze({'sensor.e':{state:'50',last_updated:iso(now)}},config,now);
  assert.equal(result.costs.knownMonthly,50);
  const linear=estimateCosts({electricityMonth:95,gasMonth:0,target:200,asOf:at(2026,6,10,12)});
  close(linear.monthlyForecast,95*30/9.5);
});

function completedMonth({gas=true,lastDay=true,fixedAt=30}={}){
  const history=new History(null);
  const stamp=lastDay?at(2026,6,30,23,45):at(2026,6,28,12);
  history.record({at:iso(stamp),powerW:{},readings:{},costs:{electricityMonth:100,gasMonth:gas?50:null}});
  return history;
}
const made=(memory,fixedMonthly,gas=10)=>trackAccuracy(memory,forecast(at(2026,6,10),{electricityMonth:30,gasMonth:gas},{fixedMonthly}),new History(null),at(2026,6,10),'2026-06');
const later=(memory,history)=>trackAccuracy(memory,{},history,at(2026,7,2),'2026-07')[0];
test('ENERGY-06 forecast and realisation are compared on the same components',()=>{
  const memory={};made(memory,30);
  const entry=later(memory,completedMonth());
  assert.equal(entry.estimatedActualEur,100+50+30);assert.equal(entry.realisation,'estimated_final');assert.equal(entry.actualEur,undefined);assert.deepEqual(entry.components,['electricity','gas','fixed']);
});
test('ENERGY-06 incomplete realisations give no accuracy figure, also after a restart',()=>{
  for(const options of [{gas:false},{lastDay:false}]){
    const memory={};made(memory,0);
    const entry=later(JSON.parse(JSON.stringify(memory)),completedMonth(options));
    assert.equal(entry.actualEur,undefined,JSON.stringify(options));assert.equal(entry.realisation,'partial');
  }
  const old={forecasts:{'2026-06':{madeAt:'x',forecastEur:150,complete:true}}};
  assert.equal(later(old,completedMonth()).actualEur,undefined,'old entry without components is not comparable');
});

test('ENERGY-07 spring and autumn: nonexistent and doubled clock times',()=>{
  assert.equal(iso(nextLocalTime(Date.parse('2026-03-28T23:00:00Z'),'02:30')),'2026-03-29T01:30:00.000Z');
  assert.equal(iso(nextLocalTime(Date.parse('2026-10-24T23:00:00Z'),'02:30')),'2026-10-25T00:30:00.000Z');
  assert.equal(iso(nextLocalTime(Date.parse('2026-10-25T00:45:00Z'),'02:30')),'2026-10-25T01:30:00.000Z','between the first and second 02:30');
  assert.equal(iso(nextLocalTime(Date.parse('2026-10-25T01:45:00Z'),'02:30')),'2026-10-26T01:30:00.000Z');
});
const NOW=Date.parse('2026-12-13T10:00:00Z');
const entity=records=>({state:'0.2',last_updated:iso(NOW),attributes:{unit_of_measurement:'€/kWh',forecast:records}});
const series=(step,count,skip=[])=>Array.from({length:count},(_,i)=>({start:iso(NOW+i*step),end:iso(NOW+(i+1)*step),price:0.2})).filter((_,i)=>!skip.includes(i));
const settings={enabled:true,maxChargeKw:7,departureTime:'18:00',sessionKwh:[30],efficiency:0.9};
test('ENERGY-07 a gap inside the window means coverage is not complete',()=>{
  const full=planSessions({priceEntity:entity(series(HOUR,12)),settings,now:NOW});
  assert.equal(full.completeHorizon,true);assert.deepEqual(full.gaps,[]);
  const holed=planSessions({priceEntity:entity(series(HOUR,12,[3])),settings,now:NOW});
  assert.equal(holed.completeHorizon,false);
  assert.deepEqual(holed.gaps,[{from:iso(NOW+3*HOUR),to:iso(NOW+4*HOUR)}]);
});
test('ENERGY-07 quarter, half-hour and hour prices keep their length despite odd or duplicate records',()=>{
  for(const step of [900000,1800000,HOUR]){
    const slots=priceSlots(entity(series(step,8)),NOW);
    assert.equal(slots.length,8);assert.ok(slots.every(s=>s.durationMinutes===step/60000),String(step));
  }
  const odd=[...series(HOUR,6),{start:iso(NOW+HOUR+5*60000),price:0.9},{start:iso(NOW),price:0.2}];
  const slots=priceSlots(entity(odd),NOW);
  assert.equal(slots.length,6);assert.ok(slots.every(s=>s.durationMinutes===60),JSON.stringify(slots.map(s=>s.durationMinutes)));
  const conflicting=priceSlots(entity([...series(HOUR,6),{start:iso(NOW+2*HOUR),price:0.8}]),NOW);
  assert.ok(!conflicting.some(s=>s.start===NOW+2*HOUR),'conflicting price for one slot is not guessed');
  const mixedDays=[...series(900000,8),...Array.from({length:4},(_,i)=>({start:iso(NOW+DAY+i*HOUR),price:0.1}))];
  assert.equal(priceSlots(entity(mixedDays),NOW).at(-1).durationMinutes,60);
});

test('ENERGY-08 the default monthly goal is 200 everywhere and an explicit choice is kept',()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,'..','energy_agent_app',name),'utf8');
  assert.match(read('config.yaml'),/^  monthly_target_eur: 200$/m);
  assert.match(read('start.cjs'),/monthly_target_eur\|\|200\)/);
  assert.equal(validateConfig({homeAssistantUrl:'http://ha',entities:{}}).monthlyTargetEur,200);
  for(const value of [250,175])assert.equal(validateConfig({homeAssistantUrl:'http://ha',entities:{},monthlyTargetEur:value}).monthlyTargetEur,value);
});
