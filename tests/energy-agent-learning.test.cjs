'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {historyForecast,learnDaily}=require('../agent/energy/forecast.cjs');
const DAY=86400000;
// 2026-06-01 is een maandag.
const START=Date.UTC(2026,5,1);
const rows=(count,value)=>Array.from({length:count},(_,i)=>{const date=new Date(START+i*DAY).toISOString().slice(0,10);return {date,value:value(i,new Date(START+i*DAY).getUTCDay())};});
const history=list=>({completeDays:(field,before,count)=>list.slice(-count)});
const weekly=(i,day)=>day===0||day===6?1:5;

test('daily errors are measured with earlier days only',()=>{
  const list=rows(9,i=>i===8?10:2);
  const learning=learnDaily(list);
  assert.equal(learning.evaluatedDays,2);
  assert.deepEqual(learning.days.at(-1),{date:'2026-06-09',predictedEur:2,actualEur:10,errorEur:8});
  assert.equal(learning.meanAbsErrorEur,4);
  assert.equal(learning.method,'base');
});
test('too little history gives no errors and no learning',()=>{
  const learning=learnDaily(rows(7,()=>2));
  assert.equal(learning.evaluatedDays,0);
  assert.equal(learning.meanAbsErrorEur,null);
  assert.equal(learning.method,'base');
});
test('weekday pattern is only used after enough comparisons with a smaller error',()=>{
  assert.equal(learnDaily(rows(28,weekly)).method,'base');
  const learning=learnDaily(rows(42,weekly));
  assert.equal(learning.method,'weekday');
  assert.equal(learning.weekdayMaeEur,0);
  assert.ok(learning.baseMaeEur>0);
  assert.equal(learnDaily(rows(42,()=>3)).method,'base');
});
test('learned month forecast follows the remaining weekdays',()=>{
  // Vrijdag 2026-07-17 12:00 lokaal: resten een halve vrijdag, 10 werkdagen en 4 weekenddagen.
  const now=Date.UTC(2026,6,17,10),list=rows(46,weekly);
  const result=historyForecast({history:history(list),costs:{electricityMonth:60,gasMonth:0},now,target:200});
  assert.equal(result.basis,'measured_month_plus_weekday_median');
  assert.ok(Math.abs(result.monthlyForecast-(60+2.5+10*5+4*1))<1e-9);
  assert.ok(result.rangeEur[0]<=result.monthlyForecast&&result.monthlyForecast<=result.rangeEur[1]);
});
test('without a weekday pattern the forecast stays on the daily median',()=>{
  const result=historyForecast({history:history(rows(42,()=>3)),costs:{electricityMonth:60,gasMonth:0},now:Date.UTC(2026,6,17,10),target:200});
  assert.equal(result.basis,'measured_month_plus_daily_median');
  assert.ok(Math.abs(result.monthlyForecast-(60+3*14.5))<1e-9);
});
