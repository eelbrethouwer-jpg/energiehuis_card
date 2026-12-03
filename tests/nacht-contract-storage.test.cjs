'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','energiehuis-card.js'),'utf8');
const registry=new Map();class FE{attachShadow(){return {addEventListener(){}}}}
const KEY='energiehuis.electricity-contracts.v1';
function mkContext(){
 const store=new Map();
 const ls={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{store.set(k,String(v));},removeItem:k=>store.delete(k)};
 const ctx={console,Date,Math,Map,Set,Array,Object,Number,String,JSON,Intl,window:{customCards:[],localStorage:ls},customElements:{get:k=>registry.get(k),define:(k,v)=>registry.set(k,v)},HTMLElement:FE};
 vm.runInNewContext(source+';globalThis.C={ehCompareRecover,ehCompareContract,EnergiehuisCard}',ctx);
 return {ctx,store,C:ctx.C};
}
const base={id:'a',name:'Vast A',type:'fixed',settlement:'separate',buy:.3,sell:.08,daily:.2,exportFee:.01};
const card=(C)=>{const c=Object.create(C.EnergiehuisCard.prototype);c._schedule=()=>{};c._ehcmpLoad=()=>{};return c;};
test('ontbrekende opslag: lege lijst zonder melding en zonder backup',()=>{
 const {C,store}=mkContext();const c=card(C);c._ehcmpInit();
 assert.equal(c._ehcmpContracts.length,0);assert.equal(c._ehcmpMessage,undefined);assert.equal(store.size,0);
});
test('geldige opslag (v1) blijft ongewijzigd leesbaar; ook kale array (oud/handmatig)',()=>{
 const {C,store}=mkContext();store.set(KEY,JSON.stringify({version:1,contracts:[base]}));
 const c=card(C);c._ehcmpInit();assert.equal(c._ehcmpContracts.length,1);assert.equal(c._ehcmpContracts[0].buy,.3);
 const r=C.ehCompareRecover(JSON.stringify([base]));assert.equal(r.contracts.length,1);assert.equal(r.problem,null);
});
test('DEFECT (gerepareerd): één ongeldig contract wiste voorheen alle contracten bij de volgende save',()=>{
 const {C,store}=mkContext();
 const bad={...base,id:'b',name:'Oud',exportFee:undefined};
 const raw=JSON.stringify({version:1,contracts:[base,bad]});store.set(KEY,raw);
 const c=card(C);c._ehcmpInit();
 assert.deepEqual(Array.from(c._ehcmpContracts,x=>x.id),['a'],'geldig contract blijft behouden');
 assert.match(c._ehcmpMessage,/1 van 2/);
 assert.equal(store.get(KEY+'.unreadable-backup'),raw,'origineel bewaard');
 const nieuw=C.ehCompareContract({...base,id:'n',name:'Nieuw'});
 c._ehcmpSave([...c._ehcmpContracts,nieuw]);
 assert.deepEqual(Array.from(JSON.parse(store.get(KEY)).contracts,x=>x.id),['a','n']);
 assert.equal(store.get(KEY+'.unreadable-backup'),raw,'backup wordt niet overschreven');
});
test('corrupte JSON en onbekend formaat: veilig leeg, origineel bewaard, geen exception',()=>{
 for(const raw of ['{kapot','"tekst"','{"version":1}','123']){
  const {C,store}=mkContext();store.set(KEY,raw);
  const c=card(C);assert.doesNotThrow(()=>c._ehcmpInit());
  assert.equal(c._ehcmpContracts.length,0);assert.ok(c._ehcmpMessage);
  assert.equal(store.get(KEY+'.unreadable-backup'),raw);
 }
});
test('dubbele id en twee referenties worden hersteld zonder dataverlies van de eerste',()=>{
 const r=require('node:assert');
 const {C}=mkContext();
 const raw=JSON.stringify({version:1,contracts:[{...base,reference:true},{...base,id:'a',name:'dubbel'},{...base,id:'c',name:'C',reference:true}]});
 const out=C.ehCompareRecover(raw);
 assert.deepEqual(Array.from(out.contracts,x=>x.id),['a','c']);
 assert.equal(out.contracts.filter(x=>x.reference).length,1);
 assert.equal(out.skipped,1);
});
test('localStorage ontbreekt of geeft fout: geen crash',()=>{
 const {C,ctx}=mkContext();
 ctx.window.localStorage={getItem(){throw new Error('geblokkeerd');},setItem(){throw new Error('geblokkeerd');}};
 const c=card(C);assert.doesNotThrow(()=>c._ehcmpInit());assert.equal(c._ehcmpContracts.length,0);
 delete ctx.window.localStorage;
 const c2=card(C);assert.doesNotThrow(()=>c2._ehcmpInit());
});
test('opslagsleutel en exportformaat ongewijzigd',()=>{
 assert.match(source,/const EH_COMPARE_STORAGE='energiehuis\.electricity-contracts\.v1'/);
 assert.match(source,/JSON\.stringify\(\{version:1,contracts:checked\}\)/);
});
