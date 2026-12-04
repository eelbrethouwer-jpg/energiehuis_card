'use strict';
// Algemene orakeltests: energiebalans, huisverbruik excl. laadpaal en praktijkruimte, kosten, contractopslag, ontbrekende historie,
// unknown/unavailable, dagovergangen, zomer-/wintertijd en behoud van de YAML-configuratie. Verwachte waarden: handberekend of eigen lus.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {load,rng}=require('./helpers.cjs');
const B=require('../../src/engines/balance-engine.cjs');
const G=load(['ehCompareContract','ehCompareList','ehCompareCalculate','ehCompareRecover','ehWindows','ehEnergyBuckets','ehRead','ehNum','EH_DEFAULTS','EnergiehuisCard','ehCountersByWindow','ehPeriodLimits']);
const near=(a,b,m,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,(m||'')+' verwacht '+b+' kreeg '+a);
const H=3600000;

test('Energiebalans (handgolden): verbruik = import - export + pv; woning = verbruik - auto - praktijk',()=>{
 // import 6, export 2, pv 5 => verbruik 9. auto 3, praktijk 1 => woning 5. Zonder praktijk geconfigureerd => woning 6.
 const iv={imp:6,exp:2,pv:5,alfen:3,praktijk:1};
 const a=B.ehBalEnergy(iv,{praktijkConfigured:true}),b=B.ehBalEnergy(iv,{praktijkConfigured:false});
 near(a.verbruik,9);near(a.woning,5);near(b.woning,6);near(a.eigenZon,3);
 assert.equal(a.complete,true);
});
test('Energiebalans (500 seeds): woning + auto + praktijk == verbruik; geen dubbeltelling; ontbrekende bron => null (geen nul)',()=>{
 const r=rng(55);
 for(let i=0;i<500;i++){
  const v=()=>+(r()*4).toFixed(3);
  const iv={imp:v(),exp:v(),pv:v(),alfen:v(),praktijk:v()};
  const e=B.ehBalEnergy(iv,{praktijkConfigured:true});
  near(e.woning+iv.alfen+iv.praktijk,iv.imp-iv.exp+iv.pv,'seed '+i,1e-9);
  const miss={...iv};delete miss[['imp','exp','pv','alfen','praktijk'][i%5]];
  const m=B.ehBalEnergy(miss,{praktijkConfigured:true});
  assert.equal(m.woning,null);assert.equal(m.verbruik,null);assert.equal(m.complete,false);
 }
});
test('Teller-reset (negatieve stap) telt niet mee en is zichtbaar',()=>{
 const e=B.ehBalEnergy({imp:5,exp:0,pv:0,alfen:-500,praktijk:0},{praktijkConfigured:true});
 assert.equal(e.woning,null);assert.ok(e.resets.includes('alfen'));
});
test('Historie huisverbruik (handgolden): home = import - export + zon - laden per dag; ontbrekende bron => null',()=>{
 const D=d=>new Date(2026,10,d).getTime();
 const bins=G.ehWindows({from:new Date(D(10)),to:new Date(D(13)),step:'day'});
 const rec=v=>v.map((x,i)=>({start:D(10+i),change:x}));
 const c={import:'i',export:'e',zonne_energie:'s',laad_energie:'v'};
 const r=G.ehEnergyBuckets({i:rec([10,12,8]),e:rec([2,3,1]),s:rec([4,5,6]),v:rec([1,2,0])},bins,'day',c,{states:{}});
 // dag1: 10-2+4-1=11; dag2: 12-3+5-2=12; dag3: 8-1+6-0=13
 assert.deepEqual(Array.from(r,b=>b.home),[11,12,13]);
 const m=G.ehEnergyBuckets({i:rec([10,12,8]),e:rec([2,3,1]),s:rec([4,5,6])},bins,'day',c,{states:{}});
 assert.deepEqual(Array.from(m,b=>b.home),[null,null,null]);
});
test('Ontbrekende historie: gat in de dagreeks blijft leeg; sum-verschil over het gat wordt niet toegerekend',()=>{
 const D=d=>new Date(2026,10,d).getTime();
 const bins=G.ehWindows({from:new Date(D(10)),to:new Date(D(14)),step:'day'});
 const out=G.ehCountersByWindow({x:[{start:D(9),sum:100},{start:D(10),sum:110},{start:D(12),sum:140},{start:D(13),sum:150}]},['x'],bins,'day',{});
 const t=bins.map(b=>out.x.totals.get(b.key));
 assert.deepEqual(Array.from(t),[10,undefined,undefined,10]);
});
test('unknown/unavailable/lege/niet-numerieke sensorwaarden geven null (nooit 0)',()=>{
 const h={states:{a:{state:'unknown'},b:{state:'unavailable'},c:{state:''},d:{state:'abc'},e:{state:'0'},f:{state:'1,5'}}};
 for(const k of ['a','b','c','d','zzz'])assert.equal(G.ehRead(h,k),null,k);
 assert.equal(G.ehRead(h,'e'),0);assert.equal(G.ehRead(h,'f'),1.5);
});
test('Kosten vast contract (handgolden): 24 uur, import 2/uur, export 0,5/uur',()=>{
 // koop 0,30 x 48 = 14,40; teruglevering 0,08 x 12 = 0,96; vast 1 dag x 0,20 = 0,20; terugleverkosten 0,01 x 12 = 0,12 => 13,76
 const from=new Date(2026,9,1),to=new Date(2026,9,2),limits={from,to,days:1};
 const rows=Array.from({length:24},(_,i)=>({t:+from+i*H,import:2,export:.5}));
 const c=G.ehCompareContract({id:'v',name:'Vast',type:'fixed',settlement:'separate',buy:.3,sell:.08,daily:.2,exportFee:.01});
 const r=G.ehCompareCalculate([c],rows,{},limits).results[0];
 near(r.total,13.76);near(r.purchase,14.4);near(r.credit,.96);near(r.fixed,.2);near(r.exportCost,.12);
 // salderen: netto afname 48-12=36 x 0,30 = 10,80; teruglevering 0 => 10,80+0,20+0,12 = 11,12
 const n=G.ehCompareContract({id:'n',name:'Net',type:'fixed',settlement:'net',buy:.3,sell:.08,daily:.2,exportFee:.01});
 near(G.ehCompareCalculate([n],rows,{},limits).results[0].total,11.12);
});
test('Kosten dynamisch (handgolden) incl. negatieve prijs: geen afkapping op 0',()=>{
 const from=new Date(2026,9,1),to=new Date(2026,9,2),limits={from,to,days:1};
 const rows=Array.from({length:24},(_,i)=>({t:+from+i*H,import:2,export:.5}));
 const price=new Map(rows.map((r,i)=>[r.t,i<12?-.10:.40]));
 const c=G.ehCompareContract({id:'d',name:'Dyn',type:'dynamic',settlement:'separate',priceEntity:'sensor.p',buy:0,sell:.08,daily:.2,exportFee:0});
 // koop: 12 uur x 2 x -0,10 = -2,40; 12 x 2 x 0,40 = 9,60 => 7,20; credit 12 x 0,08 = 0,96; vast 0,20 => 7,20-0,96+0,20 = 6,44
 const r=G.ehCompareCalculate([c],rows,{'sensor.p':price},limits).results[0];
 near(r.total,6.44);
});
test('Kosten met ontbrekend uur: totaal null (geen nulvulling); met ontbrekende prijs: dynamisch geblokkeerd, vast niet',()=>{
 const from=new Date(2026,9,1),to=new Date(2026,9,2),limits={from,to,days:1};
 const rows=Array.from({length:24},(_,i)=>({t:+from+i*H,import:2,export:.5}));
 const f=G.ehCompareContract({id:'v',name:'Vast',type:'fixed',settlement:'separate',buy:.3,sell:.08,daily:.2,exportFee:.01});
 const d=G.ehCompareContract({id:'d',name:'Dyn',type:'dynamic',settlement:'separate',priceEntity:'sensor.p',buy:0,sell:.08,daily:.2,exportFee:0});
 const holes=rows.map((x,i)=>i===5?{...x,import:null}:x);
 assert.equal(G.ehCompareCalculate([f],holes,{},limits).results[0].total,null);
 const price=new Map(rows.map(r=>[r.t,.3]));price.delete(rows[7].t);
 const res=G.ehCompareCalculate([f,d],rows,{'sensor.p':price},limits).results;
 assert.equal(res.find(x=>x.contract.id==='d').total,null);assert.ok(res.find(x=>x.contract.id==='v').total>0);
});
test('Zomer-/wintertijd: dagbakken hebben 23/24/25 uur in Europe/Amsterdam; fixe kosten tellen per kalenderdag',()=>{
 const tz=Intl.DateTimeFormat().resolvedOptions().timeZone;
 const hoursIn=(y,m,d)=>(new Date(y,m,d+1).getTime()-new Date(y,m,d).getTime())/H;
 if(tz==='Europe/Amsterdam'){
  assert.equal(hoursIn(2026,2,29),23);assert.equal(hoursIn(2026,9,25),25);assert.equal(hoursIn(2026,5,10),24);
  const bins=G.ehWindows({from:new Date(2026,2,28),to:new Date(2026,2,31),step:'day'});
  assert.equal(bins.length,3);
  assert.equal((bins[1].end-bins[1].t)/H,23,'zondag 29 maart 2026 = 23 uur');
  const bins2=G.ehWindows({from:new Date(2026,9,24),to:new Date(2026,9,27),step:'day'});
  assert.equal((bins2[1].end-bins2[1].t)/H,25);
 }else{
  assert.equal(hoursIn(2026,2,29),24);
 }
 // vaste kosten per dag, ongeacht aantal uren
 const from=new Date(2026,9,25),to=new Date(2026,9,26);
 const rows=Array.from({length:(+to-+from)/H},(_,i)=>({t:+from+i*H,import:1,export:0}));
 const c=G.ehCompareContract({id:'v',name:'Vast',type:'fixed',settlement:'separate',buy:.3,sell:.08,daily:.5,exportFee:0});
 const r=G.ehCompareCalculate([c],rows,{},{from,to,days:1}).results[0];
 near(r.total,rows.length*.3+.5);
});
test('Dagovergang: uurbakken om middernacht horen bij de juiste dag (eigen sleutel)',()=>{
 const bins=G.ehWindows({from:new Date(2026,10,10,22),to:new Date(2026,10,11,2),step:'hour'});
 assert.equal(bins.length,4);
 const day=t=>new Date(t).getDate();
 assert.deepEqual(Array.from(bins,b=>day(b.t)),[10,10,11,11]);
});
test('Contractopslag: export -> import round-trip behoudt alle velden; corrupt/ontbrekend valt veilig terug',()=>{
 const c=G.ehCompareContract({id:'a',name:'A',type:'fixed',settlement:'separate',buy:.3,sell:.08,daily:.2,exportFee:.01,reference:true});
 const json=JSON.stringify({version:1,contracts:[c]});
 const back=G.ehCompareList(JSON.parse(json).contracts);
 assert.deepEqual(JSON.parse(JSON.stringify(back)),JSON.parse(JSON.stringify([c])));
 assert.equal(G.ehCompareRecover(null).contracts.length,0);
 assert.equal(G.ehCompareRecover('{kapot').contracts.length,0);
 assert.equal(G.ehCompareRecover(json).contracts.length,1);
});
test('Behoud YAML-config: alle sleutels en standaardwaarden van v1.40.0 bestaan nog en zijn ongewijzigd',()=>{
 const base=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','eh-defaults-v1.40.0.json'),'utf8'));
 const now=JSON.parse(JSON.stringify(G.EH_DEFAULTS));
 for(const [k,v] of Object.entries(base))assert.deepEqual(now[k],v,'EH_DEFAULTS.'+k);
 assert.equal(now.charge_control_enabled,false);
 assert.equal(now.fuse_amp===undefined||typeof now.fuse_amp==='number',true);
});
test('Behoud YAML-config: setConfig bewaart onbekende en gebruikersinstellingen en overschrijft ze niet met standaardwaarden',()=>{
 const card=Object.create(G.EnergiehuisCard.prototype);
 card._metricCache=new Map();card._cupraInsightsCache=new Map();card._schedule=()=>{};card._loadHistory=()=>{};card._loadMetricData=()=>{};card._loadCostCompare=()=>{};card._loadCupraInsights=()=>{};
 try{card.setConfig({net:'sensor.mijn_p1',charge_control_enabled:false,eigen_sleutel:'x',fuse_amp:35});}catch(e){}
 assert.equal(card.config.net,'sensor.mijn_p1');assert.equal(card.config.eigen_sleutel,'x');assert.equal(card.config.fuse_amp,35);
 assert.equal(card.config.charge_control_enabled,false);
});
test('Opslagsleutel van contracten ongewijzigd',()=>{
 assert.match(require('./helpers.cjs').src,/const EH_COMPARE_STORAGE='energiehuis\.electricity-contracts\.v1'/);
});
