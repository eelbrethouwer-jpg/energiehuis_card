'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {priceDirection,buildInsights}=require('../agent/beta/energy-insights.cjs');
const H=3600000,now=Date.parse('2026-12-21T12:00:00Z');
function prices(a,b,band=0){
  return {forecastHours:Array.from({length:48},(_,i)=>({start:new Date(now+i*H).toISOString(),priceEurKwh:i<24?a:b,low:(i<24?a:b)-band,high:(i<24?a:b)+band}))};
}
test('richting vereist voldoende dekking en gescheiden bandbreedtes',()=>{
  assert.equal(priceDirection(prices(.30,.20,.01),now).direction,'lower');
  assert.equal(priceDirection(prices(.20,.30,.01),now).direction,'higher');
  assert.equal(priceDirection(prices(.30,.29,.02),now).direction,'uncertain');
  const p=prices(.30,.20);p.forecastHours.splice(0,8);
  assert.equal(priceDirection(p,now).status,'insufficient');
});
test('bekende prijzen gaan voor verwachtingen en negatieve prijzen blijven geldig',()=>{
  const p=prices(.30,.20);
  p.knownHours=Array.from({length:24},(_,i)=>({start:new Date(now+i*H).toISOString(),priceEurKwh:-.10}));
  assert.equal(priceDirection(p,now).direction,'higher');
  assert.equal(priceDirection(p,now).first.knownHours,24);
});
test('verouderde jaarvergelijking levert geen actueel advies',()=>{
  const yearComparison={at:new Date(now-3*H).toISOString(),comparison:{channels:{gasM3:{available:true}}}};
  assert.deepEqual(buildInsights({prices:prices(.3,.2),yearComparison,now}).usage,[]);
  yearComparison.at=new Date(now).toISOString();
  yearComparison.comparison.channels.gasM3.periods=[{period:'month',status:'ok',diffPct:10,diffValue:5,currentValue:55,previousValue:50,pairHours:24,coverage:1,comparedHours:24,elapsedHours:24}];
  const r=buildInsights({prices:prices(.3,.2),yearComparison,now});
  assert.equal(r.usage.length,1);assert.equal(r.automaticAction,false);
});
test('water alleen vergelijken wanneer gekoppelde uren beschikbaar zijn',()=>{
  const {compareYears}=require('../agent/beta/year-comparison.cjs');
  const map=new Map();for(let t=now-400*24*H;t<now;t+=H)map.set(t,1);
  const r=compareYears({now,channels:{waterM3:map}});
  assert.equal(r.water.status,'available');assert.equal(r.channels.waterM3.periods.find(p=>p.period==='month').status,'ok');
  assert.equal(compareYears({now}).water.status,'not_imported');
});
