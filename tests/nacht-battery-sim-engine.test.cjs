'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const E=require('../src/engines/battery-sim-engine.cjs');
const {eh20Simulate}=require('../src/engines/battery-engine.cjs');
const H=3600000;
// Deterministische dataset: 6 lokale dagen, uurrijen.
function seeded(seed){let s=seed;return()=>{s=(s*1664525+1013904223)%4294967296;return s/4294967296;};}
function dataset(seed,days=6){
 const r=seeded(seed),rows=[];const start=new Date(2026,5,1).getTime();
 for(let i=0;i<days*24;i++){
  const t=start+i*H,hr=new Date(t).getHours();
  const price=.12+.1*Math.sin((hr-6)/24*2*Math.PI)+(hr>=17&&hr<=20?.12:0)+r()*.04;
  const sun=hr>=10&&hr<=15;
  rows.push({t,end:t+H,import:sun?0:+(.2+r()*1.2).toFixed(3),export:sun?+(.5+r()*2).toFixed(3):0,price:+price.toFixed(4)});
 }
 return rows;
}
const O={capacityKwh:10,roundtrip:.88,chargeKw:3,dischargeKw:3,sell:.05,wearEurPerKwh:.02};
const decisions=sim=>sim.points.map(p=>[p.t,p.soc,p.chargedSolar,p.chargedGrid,p.discharged].join('|'));

test('GEEN look-ahead: wijzigingen na het kennishorizon veranderen eerdere beslissingen niet',()=>{
 const rows=dataset(7);const base=E.ehBsSimulate(rows,O);
 assert.ok(base.totals.gridCharged>0&&base.totals.delivered>0,'dataset moet acties opleveren');
 const rnd=seeded(99);
 for(const k of [10,30,40,60,100]){
  const T=rows[k].t,until=E.ehBsKnownUntil(T);
  // Prijzen voorbij 'until' EN P1 na T worden willekeurig vervangen.
  const mut=rows.map(r=>({...r,
   price:r.t>=until?+(rnd()*2-.5).toFixed(3):r.price,
   import:r.t>T?+(rnd()*5).toFixed(3):r.import,
   export:r.t>T?+(rnd()*5).toFixed(3):r.export}));
  const alt=E.ehBsSimulate(mut,O);
  const a=decisions(base).slice(0,k+1),b=decisions(alt).slice(0,k+1);
  assert.deepEqual(b,a,'beslissingen tot en met index '+k+' mogen niet van de toekomst afhangen');
 }
});
test('Kennishorizon: voor 13:00 alleen vandaag, vanaf 13:00 ook morgen',()=>{
 const d=h=>new Date(2026,5,10,h,30).getTime();
 assert.equal(E.ehBsKnownUntil(d(12)),new Date(2026,5,11).getTime());
 assert.equal(E.ehBsKnownUntil(d(13)),new Date(2026,5,12).getTime());
});
test('Positieve controle: de oude smart-modus van eh20Simulate LEKT wel (karakterisering, ongewijzigd gelaten)',()=>{
 const rows=dataset(7);
 const T=rows[40].t;
 const mut=rows.map(r=>r.t>T+25*H?{...r,price:r.price+5}:r);
 const a=eh20Simulate(rows,10,.88,3,'smart',.25,.05),b=eh20Simulate(mut,10,.88,3,'smart',.25,.05);
 const pa=a.points.slice(0,41).map(p=>p.chargedGrid),pb=b.points.slice(0,41).map(p=>p.chargedGrid);
 assert.notDeepEqual(pb,pa,'globaal percentiel/24h-venster maakt eerdere beslissingen afhankelijk van latere prijzen');
});
test('Energieboek klopt: SOC binnen grenzen, geen negatieve waarden, rendementsverlies zichtbaar',()=>{
 const s=E.ehBsSimulate(dataset(3),O);
 for(const p of s.points){assert.ok(p.soc>=-1e-9&&p.soc<=s.usableKwh+1e-9);}
 const t=s.totals;
 // opgeslagen in = uit (gedeeld door rendement) + eindstand
 const inStored=(t.pvCharged+t.gridCharged)*Math.sqrt(.88);
 const outStored=t.delivered/Math.sqrt(.88);
 assert.ok(Math.abs(inStored-outStored-s.endingSoc)<1e-6);
 assert.ok(t.delivered<t.pvCharged+t.gridCharged);
 assert.ok(Math.abs(t.net-(t.avoided-t.gridCost-t.lostExport-t.wearCost))<1e-9);
});
test('Vermogenslimieten en 1x40 A-netlimiet worden gerespecteerd',()=>{
 const rows=[];const t0=new Date(2026,5,1).getTime();
 for(let i=0;i<48;i++)rows.push({t:t0+i*H,end:t0+(i+1)*H,import:i%24===3?8:0.1,export:0,price:i%24===3?.01:(i%24===19?.5:.2)});
 const s=E.ehBsSimulate(rows,{...O,capacityKwh:15,chargeKw:20,dischargeKw:20,wearEurPerKwh:0});
 for(const p of s.points){assert.ok(p.chargedGrid<=20+1e-9);}
 const p3=s.points.find(p=>p.t===t0+3*H);
 assert.ok(p3.chargedGrid<=9.2-8+1e-9,'import + laden mag 9,2 kW niet overschrijden: '+p3.chargedGrid);
});
test('Degradatiekosten kunnen ontladen onrendabel maken',()=>{
 const rows=[];const t0=new Date(2026,5,1).getTime();
 for(let i=0;i<48;i++){const hr=i%24;rows.push({t:t0+i*H,end:t0+(i+1)*H,import:hr===18?2:0.1,export:0,price:hr===3?.05:hr===18?.30:.20});}
 const cheap=E.ehBsSimulate(rows,{...O,wearEurPerKwh:0});
 const pricey=E.ehBsSimulate(rows,{...O,wearEurPerKwh:.5});
 assert.ok(cheap.totals.delivered>0);
 assert.equal(pricey.totals.delivered,0);
 assert.equal(pricey.totals.gridCharged,0,'laden loont niet als slijtage het rendement opeet');
});
test('Ontbrekende data: geen nulvulling; gat = geen actie, dekking gemeld',()=>{
 const rows=dataset(5,3);rows[20]={...rows[20],import:null};rows[21]={...rows[21],export:'x'};
 const s=E.ehBsSimulate(rows,O);
 assert.equal(s.coverage.missingHours,2);
 assert.equal(s.points[20].gap,true);
 assert.equal(s.points[20].discharged,0);
 const sum=E.ehBsSummarize(s,5000);
 assert.equal(sum.perYear,null);assert.match(sum.reason,/28 geobserveerde dagen/);
});
test('Ontbrekende prijzen: geen netbeslissing en geen verzonnen prijs',()=>{
 const rows=dataset(5,3).map(r=>({...r,price:null}));
 const s=E.ehBsSimulate(rows,O);
 assert.equal(s.totals.gridCharged,0);
 assert.equal(s.totals.avoided,0);
 assert.equal(s.coverage.priceComplete,false);
 assert.ok(s.coverage.unpricedHours>0);
});
test('Zonder verkoopprijs wordt gemiste teruglevering gemeld als ontbrekende waardering, niet als 0',()=>{
 const s=E.ehBsSimulate(dataset(5,3),{...O,sell:undefined});
 assert.ok(s.coverage.valuationMissing>0);
 assert.equal(E.ehBsSummarize(s,5000).perYear,null);
});
test('Annualisering, terugverdientijd en capaciteitsvergelijking',()=>{
 const rows=dataset(11,40);
 const cmp=E.ehBsCompare(rows,[5,10,15],{...O,cycleLife:6000},c=>c*600);
 assert.equal(cmp.length,3);
 for(const c of cmp){
  assert.ok(c.wearEurPerKwh>0);
  assert.ok(c.summary.observedDays>=28);
  assert.equal(typeof c.summary.perYear,'number');
  assert.ok(Math.abs(c.summary.perYear-c.summary.perDay*365)<1e-9);
  assert.ok(c.summary.months.length>=1);
  assert.match(c.summary.seasonalCaveat,/seizoens/);
 }
 assert.ok(cmp[2].sim.totals.delivered>=cmp[0].sim.totals.delivered-1e-9,'groter vat levert niet minder energie');
 const s=cmp[1].summary;
 if(s.perYear>0)assert.ok(Math.abs(s.paybackYears-6000/s.perYear)<1e-9);
});
test('Wear per kWh en ongeldige invoer',()=>{
 assert.equal(E.ehBsWearPerKwh(6000,6000,10),0.1);
 assert.equal(E.ehBsWearPerKwh(6000,0,10),null);
 assert.equal(E.ehBsSimulate([],O),null);
 assert.equal(E.ehBsSimulate(dataset(1),{capacityKwh:0}),null);
});
