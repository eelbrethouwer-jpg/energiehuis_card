'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {snapshot}=require('../energy_agent_app/export.cjs');
const iso='2026-12-19T16:00:00Z',end='2026-12-20T06:00:00Z';
const base=()=>({agent:{status:'active',heartbeat:iso},latest:{
 costs:{electricityMonth:240,gasMonth:40,fixedMonth:20,fixedKnown:true,targetEur:200},
 monthForecast:{monthlyForecast:400,rangeEur:[370,430],quality:'indicative',status:'over_target',targetEur:200,daysAvailable:10},
 chargingPlan:{status:'ready',departAt:end,pricesKnownUntil:end,completeHorizon:true,sessions:[
  {kwh:30,feasible:true,costEur:5,directCostEur:9,savingEur:4,blocks:[{start:iso,end,kwh:30}]},
  {kwh:40,feasible:true,costEur:7,directCostEur:12,savingEur:5,blocks:[]}]},
 savings:{estimatedRealisedEur:2,estimatedCount:1,verifiedSavingEur:99}},token:'secret'});
test('snapshot exports bounded forecasts and alternative plans without summing savings',()=>{
 const s=snapshot(base());
 assert.equal(s.latest.forecast.quality,'indicative');
 assert.deepEqual(s.latest.forecast.rangeEur,[370,430]);
 assert.equal(s.latest.chargingPlan.sessions[0].blocks[0].start,iso);
 assert.equal(s.savings.latestSimulatedOpportunityEur,5);
 assert.equal(s.savings.estimatedRealisedEur,2);
 assert.equal(s.savings.verifiedSavingEur,null);
 assert.equal(JSON.stringify(s).includes('secret'),false);
});
test('unknown gas or fixed costs never produce a complete forecast',()=>{
 const b=base();b.latest.costs.gasMonth=null;b.latest.costs.fixedKnown=false;
 const s=snapshot(b);
 assert.equal(s.latest.forecast.quality,'partial');
 assert.equal(s.latest.forecast.status,'unknown');
 assert.deepEqual(s.latest.forecast.missing,['gas','fixed']);
});
test('missing and non-finite plan values remain unknown',()=>{
 const b=base();b.latest.chargingPlan.sessions=[{kwh:30,feasible:false,shortfallKwh:5,savingEur:Infinity}];
 assert.equal(snapshot(b).savings.latestSimulatedOpportunityEur,null);
 assert.equal(snapshot({}).latest.forecast,null);
 assert.equal(snapshot({}).latest.chargingPlan,null);
});
test('card handles old snapshots and renders plans and partial costs',()=>{
 const src=fs.readFileSync('src/legacy/23-energy-agent.js','utf8');
 function EnergiehuisCard(){} EnergiehuisCard.prototype._render=function(){};
 const ctx={EnergiehuisCard,Date,Number,ehEsc:s=>String(s).replaceAll('<','&lt;'),ehFmt:(n,d)=>n.toFixed(d)};
 vm.runInNewContext(src,ctx);
 const b=base();b.latest.chargingPlan.departAt='2099-12-20T06:00:00Z';
 const s=snapshot(b);ctx.data=s;
 const html=vm.runInNewContext('ehAgHtml({_ehAgData:data})',ctx);
 assert.match(html,/Maandprognose/);assert.match(html,/Cupra laadplanning/);assert.match(html,/30 kWh/);
 assert.match(html,/Geen weers- of seizoenscorrectie/);
 ctx.data={schema:1,agent:{status:'active'}};
 assert.match(vm.runInNewContext('ehAgHtml({_ehAgData:data})',ctx),/Laadplanning nog niet beschikbaar/);
});
test('analysis passes the explicit fixed-cost knowledge to the snapshot',()=>{
 const {analyze}=require('../energy_agent_app/runtime/lib.cjs');
 const now=Date.parse(iso);
 const states={e:{state:'240',last_updated:iso},g:{state:'40',last_updated:iso}};
 const config={entities:{electricityCostMonth:'e',gasCostMonth:'g'},sensorMaxAgeMinutes:30,
  fixedMonthlyEur:20,fixedCostsIncludedInSensors:false,fixedCostsKnown:true,monthlyTargetEur:200};
 const result=analyze(states,config,now);
 assert.equal(result.costs.fixedKnown,true);
 assert.equal(result.costs.knownMonthly,300);
 assert.equal(snapshot({latest:result}).latest.costs.fixedKnown,true);
 assert.equal(analyze(states,{...config,fixedCostsKnown:false},now).costs.fixedKnown,false);
});
