'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','energiehuis-card.js'),'utf8');
const registry=new Map();class FE{attachShadow(){return {addEventListener(){}}}}
const ctx={console,Date,Math,Map,Set,Array,Object,Number,String,JSON,window:{customCards:[]},customElements:{get:n=>registry.get(n),define:(n,c)=>registry.set(n,c)},HTMLElement:FE};
vm.runInNewContext(src+';globalThis.T={ehCountersByWindow,ehWindows,ehEnergyBuckets,ehBucketKey}',ctx);
const {ehCountersByWindow,ehWindows,ehEnergyBuckets}=ctx.T;
const D=(y,m,d,h=0)=>new Date(y,m,d,h).getTime();
const lim=(step,from,to)=>({from:new Date(from),to:new Date(to),step});
test('sum-verschil over een ontbrekende dag wordt niet aan de volgende dag toegerekend',()=>{
 const l=lim('day',D(2026,10,10),D(2026,10,14));
 const bins=ehWindows(l);
 // dag 9 (voorafgaand), dag 10, dag 12 ontbreekt NIET maar dag 11 ontbreekt; geen 'change' (oude HA).
 const resp={'sensor.in':[{start:D(2026,10,9),sum:100},{start:D(2026,10,10),sum:110},{start:D(2026,10,12),sum:140},{start:D(2026,10,13),sum:150}]};
 const out=ehCountersByWindow(resp,['sensor.in'],bins,'day',{});
 const get=(d)=>out['sensor.in'].totals.get(bins.find(b=>b.t===D(2026,10,d)).key);
 assert.equal(get(10),10);
 assert.equal(get(11),undefined,'ontbrekende dag blijft ontbreken');
 assert.equal(get(12),undefined,'30 kWh over twee dagen mag niet als 1 dag getoond worden');
 assert.equal(get(13),10,'na het gat is de volgende aaneengesloten dag weer geldig');
});
test('aaneengesloten sum-reeks en change blijven ongewijzigd werken (ook rond zomer-/wintertijd)',()=>{
 const l=lim('day',D(2026,9,24),D(2026,9,28));
 const bins=ehWindows(l);
 const resp={'sensor.in':[{start:D(2026,9,23),sum:0},{start:D(2026,9,24),sum:5},{start:D(2026,9,25),sum:9},{start:D(2026,9,26),sum:12},{start:D(2026,9,27),sum:20}]};
 const t=ehCountersByWindow(resp,['sensor.in'],bins,'day',{})['sensor.in'].totals;
 assert.deepEqual(Array.from(bins,b=>t.get(b.key)),[5,4,3,8]);
 const withChange={'sensor.in':[{start:D(2026,9,24),change:2},{start:D(2026,9,26),change:3}]};
 const t2=ehCountersByWindow(withChange,['sensor.in'],bins,'day',{})['sensor.in'].totals;
 assert.equal(t2.get(bins[0].key),2);assert.equal(t2.get(bins[1].key),undefined);assert.equal(t2.get(bins[2].key),3);
});
test('uurstappen en maandstappen: gat wordt niet verdeeld',()=>{
 const l=lim('hour',D(2026,10,10,0),D(2026,10,10,6));
 const bins=ehWindows(l);
 const resp={'sensor.in':[{start:D(2026,10,9,23),sum:10},{start:D(2026,10,10,0),sum:11},{start:D(2026,10,10,3),sum:20},{start:D(2026,10,10,4),sum:21}]};
 const t=ehCountersByWindow(resp,['sensor.in'],bins,'hour',{})['sensor.in'].totals;
 assert.equal(t.get(bins[0].key),1);assert.equal(t.get(bins[1].key),undefined);assert.equal(t.get(bins[3].key),undefined);assert.equal(t.get(bins[4].key),1);
 const lm=lim('month',D(2026,8,1),D(2026,11,1));
 const mb=ehWindows(lm);
 const m={'sensor.in':[{start:D(2026,7,1),sum:0},{start:D(2026,8,1),sum:100},{start:D(2026,10,1),sum:300}]};
 const tm=ehCountersByWindow(m,['sensor.in'],mb,'month',{})['sensor.in'].totals;
 assert.equal(tm.get(mb[0].key),100);assert.equal(tm.get(mb[1].key),undefined);assert.equal(tm.get(mb[2].key),undefined);
});
test('huisverbruik wordt niet afgeleid uit een deels ontbrekende dag',()=>{
 const l=lim('day',D(2026,10,10),D(2026,10,12));
 const bins=ehWindows(l);
 const c={import:'i',export:'e',zonne_energie:'s',laad_energie:'v'};
 const rec=(a,b)=>[{start:D(2026,10,9),sum:a},{start:D(2026,10,10),sum:a+5},{start:D(2026,10,12),sum:a+20}];
 const zero=[{start:D(2026,10,9),sum:0},{start:D(2026,10,10),sum:0},{start:D(2026,10,12),sum:0}];
 const resp={i:rec(0),e:zero,s:zero,v:zero};
 const rows=ehEnergyBuckets(resp,bins,'day',c,{states:{}});
 assert.equal(rows[0].home,5);
 assert.equal(rows[1].home,null);
});
