'use strict';
// Onafhankelijke orakeltests voor de thuisbatterij-simulatie (ehBsSimulate, ehBsSummarize, ehBsCompare, ehBsKnownUntil).
// Verwachte waarden: handberekende goldens (afleiding in commentaar) en een eigen replay van de uitgevoerde acties; nooit de totalen van de engine zelf.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load,rng}=require('./helpers.cjs');
const E=load(['ehBsSimulate','ehBsSummarize','ehBsCompare','ehBsKnownUntil','ehBsWearPerKwh']);
const H=3600000,D0=new Date(2026,5,10).getTime(); // lokale middernacht (zomer)
const S=Math.sqrt(.88); // laad- en ontlaadrendement bij 88% rondrendement (gelijk verdeeld)
const row=(i,imp,exp,price)=>({t:D0+i*H,end:D0+(i+1)*H,import:imp,export:exp,price});
const near=(a,b,m,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,(m||'')+' verwacht '+b+' kreeg '+a);
const O={capacityKwh:10,roundtrip:.88,chargeKw:3,dischargeKw:3,sell:.05,wearEurPerKwh:0};

test('Golden zon-only (afleiding): 2+3 kWh opgeslagen, 4 kWh ontladen, netto 0,95 euro',()=>{
 // u0 export 2: opslag 2, soc 2*S. u1 export 4 maar laadlimiet 3: opslag 3, soc 5*S. u2 import 1: levert 1, soc 5S-1/S. u3 import 5: levert min(5, 3 kW)=3.
 // Geleverd 4 kWh x 0,30 = 1,20; gemiste teruglevering 5 x 0,05 = 0,25; netto 0,95. Eindstand 5S-4/S.
 const rows=[row(0,0,2,.30),row(1,0,4,.30),row(2,1,0,.30),row(3,5,0,.30)];
 const s=E.ehBsSimulate(rows,{...O,strategy:'solar'});
 near(s.totals.pvCharged,5);near(s.totals.delivered,4);near(s.totals.net,4*.30-5*.05);
 near(s.endingSoc,5*S-4/S);near(s.totals.gridCharged,0);
});
test('Golden goedkoop laden / duur ontladen: 3 kWh uit het net (0,10) wordt 2,64 kWh geleverd (0,40)',()=>{
 // idx0 (prijs .10, import .5): net laden 3 kWh (limiet 3 kW), opgeslagen 3S. idx1/2 (prijs .40, import 2): levert totaal 3*0,88=2,64 kWh.
 // Netto = 2,64*0,40 - 3*0,10 = 0,756. Rendementsverlies = 3-2,64 = 0,36 kWh.
 const rows=[row(0,.5,0,.10),row(1,2,0,.40),row(2,2,0,.40),row(3,2,0,.40)];
 const s=E.ehBsSimulate(rows,O);
 near(s.totals.gridCharged,3);near(s.totals.delivered,2.64);near(s.totals.net,2.64*.40-3*.10);
 near(s.endingSoc,0,'alles geleverd',1e-9);
});
test('Golden negatieve prijs: laden tegen -0,05 levert geld op (3 x 0,05), later 2,64 kWh x 0,30',()=>{
 const rows=[row(0,.5,0,-.05),row(1,2,0,.30),row(2,2,0,.30),row(3,2,0,.30)];
 const s=E.ehBsSimulate(rows,O);
 near(s.totals.gridCost,-.15);near(s.totals.net,2.64*.30+3*.05);
});
test('Onrendabele cyclus: slijtage 0,50 euro/kWh > spread => er wordt niet geladen of ontladen; netto 0',()=>{
 const rows=[row(0,.5,0,.10),row(1,2,0,.40),row(2,2,0,.40)];
 const s=E.ehBsSimulate(rows,{...O,wearEurPerKwh:.5});
 near(s.totals.gridCharged,0);near(s.totals.delivered,0);near(s.totals.net,0);
});
test('Degradatiekosten: slijtage 0,05/kWh verlaagt netto exact met 0,05 x geleverd t.o.v. 0 slijtage',()=>{
 const rows=[row(0,.5,0,.10),row(1,2,0,.40),row(2,2,0,.40),row(3,2,0,.40)];
 const a=E.ehBsSimulate(rows,O),b=E.ehBsSimulate(rows,{...O,wearEurPerKwh:.05});
 near(b.totals.delivered,a.totals.delivered);near(a.totals.net-b.totals.net,.05*a.totals.delivered);
 near(E.ehBsWearPerKwh(6000,6000,10),0.1,'6000 euro / (6000 cycli x 10 kWh)');
});
test('Min/max SOC en vermogenslimieten: bruikbaar 80% van 10 = 8 kWh; laden nooit > limiet x uren',()=>{
 const rows=Array.from({length:12},(_,i)=>row(i,0,5,.2)); // 5 kWh export per uur
 const s=E.ehBsSimulate(rows,{...O,usablePct:80,chargeKw:2,strategy:'solar'});
 for(const p of s.points){assert.ok(p.soc<=8+1e-9);assert.ok(p.chargedSolar<=2+1e-9);}
 near(s.points[s.points.length-1].soc,8);
 // 8 kWh opslag bij S: invoer nodig 8/S per kWh... eerste uren 2 kWh x S = 1,876 per uur => na 5 uur > 8 => begrensd
 near(s.points[0].soc,2*S);
});
test('Geen dubbeltelling zon: totaal opgeslagen zonne-energie <= totale export; kosten zonnelading = opgeslagen x verkoopprijs',()=>{
 const r=rng(11);const rows=Array.from({length:72},(_,i)=>row(i,r()<.5?+(r()*2).toFixed(2):0,r()<.5?+(r()*3).toFixed(2):0,+(.1+r()*.3).toFixed(3)));
 for(const x of rows){if(x.import>0&&x.export>0)x.export=0;}
 const s=E.ehBsSimulate(rows,{...O,strategy:'solar'});
 const exp=rows.reduce((a,x)=>a+x.export,0);
 assert.ok(s.totals.pvCharged<=exp+1e-9);
 near(s.totals.lostExport,s.totals.pvCharged*.05);
 assert.equal(s.totals.gridCharged,0);
});
test('Replay-orakel (60 seeds): eigen herberekening van SOC en euro-totalen uit de uitgevoerde acties komt overeen',()=>{
 for(let seed=1;seed<=60;seed++){
  const r=rng(1000+seed);
  const rows=Array.from({length:96},(_,i)=>{const hr=i%24,sun=hr>=10&&hr<=15;return row(i,sun?0:+(.1+r()*1.5).toFixed(2),sun?+(r()*3).toFixed(2):0,+(.08+.2*Math.abs(Math.sin(i/5))+(hr>=17&&hr<=20?.15:0)).toFixed(3));});
  const o={...O,capacityKwh:[5,10,15][seed%3],chargeKw:[2,3,5][seed%3],dischargeKw:[2,3,5][(seed+1)%3],wearEurPerKwh:[0,.02,.05][seed%3]};
  const s=E.ehBsSimulate(rows,o);
  let soc=0,net=0,delivered=0,pv=0,grid=0;
  s.points.forEach((p,i)=>{
   const x=rows[i];
   assert.ok(p.chargedSolar<=x.export+1e-9&&p.discharged<=x.import+1e-9,'seed '+seed+' i '+i);
   assert.ok(p.chargedSolar<=o.chargeKw+1e-9&&p.chargedGrid<=o.chargeKw+1e-9&&p.discharged<=o.dischargeKw+1e-9);
   assert.ok(p.chargedGrid+x.import<=9.2+1e-9||p.chargedGrid===0,'1x40A: netlaad + import <= 9,2 kW');
   soc+=(p.chargedSolar+p.chargedGrid)*S-p.discharged/S;
   assert.ok(soc>=-1e-9&&soc<=o.capacityKwh+1e-9);
   near(p.soc,Math.max(0,soc),'soc replay seed '+seed+' i '+i,1e-7);
   net+=p.discharged*x.price-p.chargedGrid*x.price-p.chargedSolar*.05-p.discharged*o.wearEurPerKwh;
   delivered+=p.discharged;pv+=p.chargedSolar;grid+=p.chargedGrid;
  });
  near(s.totals.net,net,'netto seed '+seed,1e-7);near(s.totals.delivered,delivered,'',1e-7);near(s.totals.pvCharged,pv,'',1e-7);near(s.totals.gridCharged,grid,'',1e-7);
  // energiebehoud: opgeslagen uit = in x rendement - eindstand
  near(delivered/S+s.endingSoc,(pv+grid)*S,'energiebehoud',1e-6);
 }
});
test('Geen toekomstige prijzen (3 seeds, andere dataset dan de bestaande test): mutatie voorbij de kennishorizon verandert eerdere beslissingen niet',()=>{
 for(const seed of [5,6,7]){
  const r=rng(seed);
  const rows=Array.from({length:120},(_,i)=>{const hr=i%24;return row(i,hr>=10&&hr<=15?0:+(.2+r()).toFixed(2),hr>=10&&hr<=15?+(1+r()*2).toFixed(2):0,+(.1+r()*.3).toFixed(3));});
  const base=E.ehBsSimulate(rows,O);
  for(const k of [7,26,50,77]){
   const T=rows[k].t,until=E.ehBsKnownUntil(T);
   const mut=rows.map(x=>({...x,price:x.t>=until?9:x.price,import:x.t>T?7:x.import,export:x.t>T?0:x.export}));
   const alt=E.ehBsSimulate(mut,O);
   for(let i=0;i<=k;i++){near(alt.points[i].chargedGrid,base.points[i].chargedGrid,'k'+k+' i'+i);near(alt.points[i].discharged,base.points[i].discharged);near(alt.points[i].soc,base.points[i].soc);}
  }
 }
});
test('Kennishorizon: lokaal voor 13:00 alleen vandaag, vanaf 13:00 ook morgen (eigen datumrekenkunde)',()=>{
 const at=(h)=>new Date(2026,5,10,h,0).getTime();
 assert.equal(E.ehBsKnownUntil(at(12)),new Date(2026,5,11,0,0).getTime());
 assert.equal(E.ehBsKnownUntil(at(13)),new Date(2026,5,12,0,0).getTime());
});
test('Dag-/maandbesparing: som per dag en per maand == totaal; jaar pas na >=28 dagen met 90% dekking',()=>{
 const r=rng(3);const rows=[];
 for(let i=0;i<24*35;i++){const hr=i%24,sun=hr>=10&&hr<=15;rows.push(row(i,sun?0:+(.2+r()).toFixed(2),sun?+(1+r()*2).toFixed(2):0,+(.1+.2*Math.abs(Math.sin(i/7))).toFixed(3)));}
 const s=E.ehBsSimulate(rows,O);const sum=E.ehBsSummarize(s,5000);
 near(s.daily.reduce((a,d)=>a+d.net,0),s.totals.net,'dagen',1e-7);
 near(sum.months.reduce((a,m)=>a+m.net,0),s.totals.net,'maanden',1e-7);
 assert.ok(sum.observedDays>=28);near(sum.perYear,s.totals.net/sum.observedDays*365,'jaar',1e-7);
 if(sum.perYear>0)near(sum.paybackYears,5000/sum.perYear,'terugverdientijd',1e-9);
 const short=E.ehBsSummarize(E.ehBsSimulate(rows.slice(0,24*10),O),5000);
 assert.equal(short.perYear,null);assert.equal(short.paybackYears,null);
 // te lage dekking: elke 5e uur ontbreekt => <90% => geen jaarcijfer
 const holes=rows.map((x,i)=>i%5===0?{...x,import:null}:x);
 assert.equal(E.ehBsSummarize(E.ehBsSimulate(holes,O),5000).perYear,null);
});
test('Capaciteitsvergelijking zon-only: geleverde energie neemt niet af met grotere capaciteit; eigen bovengrens = som van vraag',()=>{
 const r=rng(9);const rows=Array.from({length:240},(_,i)=>{const hr=i%24,sun=hr>=10&&hr<=15;return row(i,sun?0:+(.3+r()).toFixed(2),sun?+(2+r()*3).toFixed(2):0,.25);});
 const cmp=E.ehBsCompare(rows,[5,10,15],{...O,strategy:'solar',chargeKw:10,dischargeKw:10},c=>c*600);
 const dem=rows.reduce((a,x)=>a+x.import,0);
 for(let i=1;i<3;i++)assert.ok(cmp[i].sim.totals.delivered>=cmp[i-1].sim.totals.delivered-1e-9);
 for(const c of cmp)assert.ok(c.sim.totals.delivered<=dem+1e-9);
 near(cmp[1].capex,6000);
});
test('Ontbrekende data: gat = geen actie en geen nul-invulling; ontbrekende prijs => geen netbeslissing',()=>{
 const rows=[row(0,.5,0,.10),row(1,2,0,.40),row(2,2,0,.40),row(3,2,0,.40)];
 rows[1].import=null; // gat
 const s=E.ehBsSimulate(rows,O);
 assert.equal(s.points[1].gap,true);assert.equal(s.coverage.missingHours,1);near(s.points[1].discharged,0);
 const noPrice=E.ehBsSimulate(rows.map(x=>({...x,price:null})),O);
 near(noPrice.totals.gridCharged,0);assert.equal(noPrice.coverage.priceComplete,false);
});
