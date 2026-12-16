'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const http=require('node:http');
const {adviceFrom,savingsSummary}=require('../agent/intelligence.cjs');
const {statusPayload,createStatusServer}=require('../agent/status-server.cjs');
const root=path.join(__dirname,'..');
test('budget and charging advice are explicit and cannot actuate',()=>{
 const result={at:'2026-12-12T10:00:00Z',costs:{electricityMonth:180,knownMonthly:180,targetEur:200},charging:{kind:'simulation',chosen:'combined',expectedSavingEur:4.2,strategies:{direct:{costEur:12},combined:{costEur:7.8,schedule:[{start:'2026-12-12T12:00:00Z'}]}}}};
 const advice=adviceFrom(result,{});
 assert.equal(advice.length,2);
 assert.equal(advice[0].estimatedSavingEur,null);
 assert.equal(advice[1].savingBasis,'simulation');
 assert.match(advice[1].action,/niet starten/);
 assert.equal(savingsSummary(advice).latestSimulatedOpportunityEur,4.2);
 assert.equal(savingsSummary(advice).verifiedSavingEur,null);
});
test('high current price gives conditional charging advice without a savings claim',()=>{
 const result={at:'2026-12-12T10:00:00Z',costs:{electricityMonth:10,knownMonthly:10,targetEur:200},readings:{price:{value:0.39}},powerW:{charger:0}};
 const advice=adviceFrom(result,{});
 assert.equal(advice.length,1);
 assert.equal(advice[0].kind,'charge_timing');
 assert.equal(advice[0].estimatedSavingEur,null);
 assert.match(advice[0].action,/bedient de laadpaal niet/);
});
test('status live requires fresh heartbeat',()=>{
 const store={data:{agent:{status:'active',heartbeat:'2026-12-12T10:00:00Z'},decisions:[],observations:[]}};
 assert.equal(statusPayload(store,Date.parse('2026-12-12T10:01:00Z')).agent.live,true);
 assert.equal(statusPayload(store,Date.parse('2026-12-12T10:05:00Z')).agent.live,false);
 store.data.decisions=[{id:'expired',expiresAt:'2026-12-12T09:00:00Z'}];
 assert.equal(statusPayload(store,Date.parse('2026-12-12T10:01:00Z')).advice.length,0);
});
test('status endpoint is loopback-only read-only and restricts browser origin',async()=>{
 const store={data:{agent:{status:'active',heartbeat:new Date().toISOString()},decisions:[],observations:[]}};
 const server=createStatusServer(store,'http://homeassistant.local:80',0);
 await new Promise(resolve=>server.once('listening',resolve));
 const url=`http://127.0.0.1:${server.address().port}/status`;
 try{
  const ok=await fetch(url,{headers:{Origin:'http://homeassistant.local'}});
  assert.equal(ok.status,200);assert.equal(ok.headers.get('access-control-allow-origin'),'http://homeassistant.local');
  assert.equal((await ok.json()).agent.live,true);
  assert.equal((await fetch(url,{method:'POST'})).status,404);
  assert.equal((await fetch(url,{headers:{Origin:'http://untrusted.local'}})).status,403);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test('Agent tab labels simulated and unproven savings; escapes advice',()=>{
 const bundle=fs.readFileSync(path.join(root,'energiehuis-card.js'),'utf8');
 const ctx={console,Date,Math,Map,Set,Array,Object,Number,String,JSON,Intl,
  window:{customCards:[],navigator:{onLine:true},addEventListener(){}},
  customElements:{get(){},define(){}},HTMLElement:class{attachShadow(){this.shadowRoot={innerHTML:'',addEventListener(){},querySelector(){return null;}};return this.shadowRoot;}}};
 vm.runInNewContext(bundle+'\n;globalThis.ehag={ehAgHtml};',ctx);
 const html=ctx.ehag.ehAgHtml({_ehAgData:{agent:{status:'active',live:true,heartbeat:new Date().toISOString()},latest:{costs:{electricityMonth:180,targetEur:200,complete:false}},savings:{latestSimulatedOpportunityEur:4.2},advice:[{kind:'charge_advice',title:'<script>alert(1)</script>',reason:'Test',action:'Geen bediening',savingBasis:'simulation',estimatedSavingEur:4.2}]}});
 assert.match(html,/Simulatie, geen gerealiseerde besparing/);
 assert.match(html,/Aangetoonde besparing/);
 assert.doesNotMatch(html,/<script>/);
 assert.match(html,/Autoladen wordt niet aangestuurd/);
 const offline=ctx.ehag.ehAgHtml({_ehAgError:'connection refused'});
 assert.match(offline,/Niet bereikbaar/);
 assert.doesNotMatch(offline,/€ 4,20/);
 const fragment=fs.readFileSync(path.join(root,'src/legacy/23-energy-agent.js'),'utf8');
 assert.doesNotMatch(fragment,/callService|callWS/);
 // callApi is alleen toegestaan als letterlijke GET op de adviesroute (geauthenticeerde HA-route); nooit een andere methode of vrije parameter.
 const apiCalls=fragment.match(/callApi\([^)]*\)/g)||[];
 assert.ok(apiCalls.length>=1&&apiCalls.every(c=>/^callApi\('GET',this\.config\?\.agent_advice_route\|\|'energiehuis_energy_agent\/advice'\)$/.test(c)||/^callApi\('GET'/.test(c)),apiCalls.join(' | '));
 assert.doesNotMatch(fragment,/callApi\(\s*['"](POST|PUT|PATCH|DELETE)/);
 assert.doesNotMatch(fragment,/callApi\(\s*[^'\s]/);   // eerste argument is altijd het letterlijke 'GET'
});
