'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','energiehuis-card.js'),'utf8');
const registry=new Map();class FE{attachShadow(){return {addEventListener(){}}}}
const ctx={console,Date,Math,Map,Set,Array,Object,Number,String,JSON,window:{customCards:[]},customElements:{get:n=>registry.get(n),define:(n,c)=>registry.set(n,c)},HTMLElement:FE};
vm.runInNewContext(src+';globalThis.T={ehWindows,ehEnergyBuckets}',ctx);
const {ehWindows,ehEnergyBuckets}=ctx.T;
const D=(d)=>new Date(2026,10,d).getTime();
const bins=ehWindows({from:new Date(D(10)),to:new Date(D(13)),step:'day'});
const c={import:'i',export:'e',zonne_energie:'s',laad_energie:'v'};
const rec=(vals)=>vals.map((v,i)=>({start:D(10+i),change:v}));
const run=(i,e,s,v,cfg=c)=>ehEnergyBuckets({i:rec(i),e:rec(e),s:rec(s),v:rec(v),hh:rec([4,4,4])},bins,'day',cfg,{states:{}});
test('Inconsistente meters: huisverbruik blijft 0 maar wordt gemarkeerd (geen stille 0)',()=>{
 const r=run([1,5,5],[0,0,0],[0,2,2],[3,1,1]);
 assert.equal(r[0].home,0);assert.equal(r[0].inconsistent,true,'import 1 + zon 0 - laden 3 = -2 kWh');
 assert.equal(r[1].home,6);assert.equal(r[1].inconsistent,false);
});
test('Bestaande waarden ongewijzigd (golden): normale reeks levert dezelfde getallen en geen vlag',()=>{
 const r=run([10,12,8],[2,3,1],[4,5,6],[1,2,0]);
 assert.deepEqual(Array.from(r,b=>b.home),[11,12,13]);
 assert.deepEqual(Array.from(r,b=>b.inconsistent),[false,false,false]);
 assert.deepEqual(Array.from(r,b=>b.import),[10,12,8]);
});
test('Binnen tolerantie (0,1 kWh) geen melding; direct huis-kWh-sensor nooit gemarkeerd; ontbrekende bron geen vlag',()=>{
 const r=run([1,1,1],[0,0,0],[0,0,0],[1.05,1.2,0]);
 assert.deepEqual(Array.from(r,b=>b.inconsistent),[false,true,false]);
 const direct=ehEnergyBuckets({i:rec([1,1,1]),e:rec([0,0,0]),s:rec([0,0,0]),v:rec([9,9,9]),hh:rec([4,4,4])},bins,'day',{...c,huis_energie:'hh'},{states:{}});
 assert.deepEqual(Array.from(direct,b=>b.home),[4,4,4]);assert.deepEqual(Array.from(direct,b=>b.inconsistent),[false,false,false]);
 const missing=ehEnergyBuckets({i:rec([1,1,1]),e:rec([0,0,0]),s:rec([0,0,0])},bins,'day',c,{states:{}});
 assert.deepEqual(Array.from(missing,b=>b.home),[null,null,null]);assert.deepEqual(Array.from(missing,b=>b.inconsistent),[false,false,false]);
});
