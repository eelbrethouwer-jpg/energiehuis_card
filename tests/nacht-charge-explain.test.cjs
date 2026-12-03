'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const E=require('../src/engines/charge-explain-engine.cjs');
const src=fs.readFileSync(path.join(__dirname,'..','energiehuis-card.js'),'utf8');
const registry=new Map();class FE{attachShadow(){return {addEventListener(){}}}}
const ctx={console,Date,Math,Map,Set,Array,Object,Number,String,JSON,window:{customCards:[]},customElements:{get:n=>registry.get(n),define:(n,c)=>registry.set(n,c)},HTMLElement:FE};
vm.runInNewContext(src+';globalThis.T={eh17Plan,eh24ChargeLimit}',ctx);
const {eh17Plan,eh24ChargeLimit}=ctx.T;
const H=3600000,t0=Date.UTC(2026,11,3,22);
const iso=i=>new Date(t0+i*H).toISOString();
const now=new Date(t0+15*60000),dep=new Date(t0+9*H).toISOString();
const mk=(f)=>Array.from({length:9},(_,i)=>({t:iso(i),p:f(i)}));
const run=(need,kw,mode,prices,opts)=>{
 const plan=eh17Plan(prices,now,dep,need,kw,mode,opts);
 const baseline=eh17Plan(prices,now,dep,need,kw,'direct',opts);
 return {plan,x:E.ehCxExplain({plan,baseline,prices,now,departure:dep,needKwh:need})};
};
test('Slim: tijdvakken krijgen prijsrang, besparing t.o.v. direct en eindmarge',()=>{
 const prices=mk(i=>[.30,.28,.25,.10,.08,.09,.11,.20,.22][i]);
 const {x}=run(30,7.4,'slim',prices,{houseW:500});
 assert.equal(x.verdict,'complete');
 assert.ok(x.savingsVsDirect>0);
 assert.ok(x.slots.every(s=>s.rank<=6),'alleen de goedkoopste uren');
 assert.equal(x.slots.find(s=>s.price===.08).rank,1);
 assert.match(x.slots[0].reason,/Prijsrang/);
 assert.ok(x.finishMarginHours>=0);
 assert.match(x.summary,/Plan laadt/);
});
test('Volledige sessie 40 kWh past niet in 3 uur: partial, vermogen om te halen, geen verzonnen succes',()=>{
 const prices=mk(i=>.2);
 const dep3=new Date(t0+3*H).toISOString();
 const plan=eh17Plan(prices,now,dep3,40,7.4,'slim',{houseW:500});
 const x=E.ehCxExplain({plan,prices,now,departure:dep3,needKwh:40});
 assert.equal(x.verdict,'partial');
 assert.ok(x.requiredWallKwToFinish>7.4);
 assert.ok(x.warnings.some(w=>/Niet alles past/.test(w)));
 assert.equal(x.savingsVsDirect,null);
});
test('Ontbrekende prijzen en onbekende huisbelasting worden gemeld',()=>{
 const prices=mk(i=>[.3,.2,.1,.2,.2,.2,.2,.2,.2][i]).filter((_,i)=>i!==4&&i!==5);
 const {x}=run(10,7.4,'slim',prices,{});
 assert.equal(x.window.missingHours,2);
 assert.ok(x.warnings.some(w=>/geen prijs/.test(w)));
 assert.ok(x.warnings.some(w=>/Huisbelasting onbekend/.test(w)));
});
test('Negatieve prijs wordt benoemd; zonne-modus zonder vergoeding geeft onbekende kosten',()=>{
 const prices=mk(i=>i===3?-0.05:.2);
 const {x}=run(10,7.4,'slim',prices,{houseW:500});
 assert.ok(x.slots.some(s=>s.price<0&&/negatieve prijs/.test(s.reason)));
 assert.ok(x.warnings.some(w=>/negatieve/.test(w)));
 const sun=eh17Plan(prices,now,dep,5,7.4,'sun',{houseW:500,solar:prices.map(p=>({t:Date.parse(p.t),pv:6}))});
 const xs=E.ehCxExplain({plan:sun,prices,now,departure:dep,needKwh:5});
 assert.equal(sun.cost,null);
 assert.ok(xs.warnings.some(w=>/terugleververgoeding/.test(w)));
});
test('Fout, pauze en ontbrekend plan',()=>{
 const prices=mk(()=>.2);
 assert.equal(E.ehCxExplain(null).verdict,'error');
 const err=eh17Plan(prices,now,dep,0,7.4,'slim',{});
 assert.equal(E.ehCxExplain({plan:err,prices,now,departure:dep}).verdict,'error');
 const pause=eh17Plan(prices,now,dep,10,7.4,'pause',{});
 assert.equal(E.ehCxExplain({plan:pause,prices,now,departure:dep,needKwh:10}).verdict,'pause');
});
test('Eigenschapstest eh17Plan (3000 gevallen): 1x40 A-grens, venster, kWh-balans, 30-40 kWh sessies',()=>{
 let s=42;const rnd=()=>{s=(s*1664525+1013904223)%4294967296;return s/4294967296;};
 let checked=0;
 for(let i=0;i<3000;i++){
  const n=new Date(Date.UTC(2026,11,3,22,Math.floor(rnd()*60)));
  const d=new Date(n.getTime()+(2+Math.floor(rnd()*12))*H+Math.floor(rnd()*H)).toISOString();
  const pr=[];for(let t=Math.floor(n/H)*H;t<Date.parse(d)+H;t+=H)if(rnd()<.9)pr.push({t:new Date(t).toISOString(),p:+(rnd()*.6-.1).toFixed(3)});
  const need=[30,35,40][Math.floor(rnd()*3)],kw=[3.7,7.4,11][Math.floor(rnd()*3)],house=[null,0,2000,6000][Math.floor(rnd()*4)];
  const mode=['direct','slim'][Math.floor(rnd()*2)];
  const p=eh17Plan(pr,n,d,need,kw,mode,{houseW:house});
  if(p.error)continue;checked++;
  const lim=eh24ChargeLimit({houseW:house}).maxKw;
  let sum=0;
  for(const sl of p.selected){
   assert.ok(sl.wallKw<=Math.min(kw,lim)+1e-9);
   assert.ok(sl.slotStart>=n.getTime()&&sl.slotEnd<=Date.parse(d));
   sum+=sl.kWh;
  }
  assert.ok(Math.abs(sum+p.remaining-need)<1e-6);
  const x=E.ehCxExplain({plan:p,prices:pr,now:n,departure:d,needKwh:need});
  assert.equal(x.verdict,p.remaining<=.05?'complete':p.totalKwh>0?'partial':'none');
 }
 assert.ok(checked>1500);
});
