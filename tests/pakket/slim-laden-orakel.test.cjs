'use strict';
// Onafhankelijke orakeltests voor Slim laden (eh17Plan). Verwachte waarden komen uit een eigen dynamisch-programmeer-orakel
// (hele kWh-stappen, volledig opsommend) en uit handberekende goldens, NIET uit eh17Plan zelf.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load,rng}=require('./helpers.cjs');
const {eh17Plan,eh24ChargeReading,eh24ChargeLimit}=load(['eh17Plan','eh24ChargeReading','eh24ChargeLimit']);
const H=3600000,T0=Date.UTC(2026,11,3,22); // 22:00 UTC
const iso=i=>new Date(T0+i*H).toISOString();
const NOW=new Date(T0); // hele uur => alle uren volledig
const priceRows=a=>a.map((p,i)=>({t:iso(i),p}));
const dep=n=>new Date(T0+n*H).toISOString();

// Orakel: minimale kosten om exact `need` (geheel aantal kWh) te leveren met uurslots van gelijke capaciteit `cap` (geheel kWh/uur),
// via DP over slots en reeds geleverde kWh (geen sortering/greedy, dus een andere methode dan de planner). eff=1 => muurenergie = kWh.
function oracleMinCost(prices,cap,need){
 const INF=Infinity;let best=Array(need+1).fill(INF);best[0]=0;
 for(const p of prices){
  const next=Array(need+1).fill(INF);
  for(let d=0;d<=need;d++){if(best[d]===INF)continue;for(let x=0;x<=cap&&d+x<=need;x++){const c=best[d]+x*p;if(c<next[d+x])next[d+x]=c;}}
  best=next;
 }
 return best[need];
}
const near=(a,b,m)=>assert.ok(Math.abs(a-b)<1e-9,(m||'')+' verwacht '+b+' kreeg '+a);

test('Orakel (DP): slim-kosten == minimale kosten, 30 en 40 kWh, 200 seeds, incl. negatieve prijzen',()=>{
 const r=rng(20261203);let n=0;
 for(let i=0;i<200;i++){
  const hours=6+Math.floor(r()*8);
  const prices=Array.from({length:hours},()=>+(r()*.7-.15).toFixed(2)); // -0.15 .. 0.55
  const need=[30,40][i%2];
  const cap=7; // kW verzoek 7, huis 1000 W => grens 7,36 kW => 7 kW; eff 1
  if(hours*cap<need)continue;
  const plan=eh17Plan(priceRows(prices),NOW,dep(hours),need,cap,'slim',{houseW:1000,efficiency:1});
  assert.equal(plan.error,null);assert.ok(plan.remaining<1e-9);
  near(plan.cost,oracleMinCost(prices,cap,need),'seed '+i+' prijzen '+prices.join(','));n++;
 }
 assert.ok(n>150);
});
test('Orakel: direct = chronologisch vullen (eigen lus) met 7 kW per uur',()=>{
 const r=rng(7);
 for(let i=0;i<50;i++){
  const prices=Array.from({length:10},()=>+(r()*.5).toFixed(2));const need=[30,40][i%2];
  let left=need,cost=0;for(const p of prices){const x=Math.min(7,left);cost+=x*p;left-=x;if(left<=0)break;}
  const plan=eh17Plan(priceRows(prices),NOW,dep(10),need,7,'direct',{houseW:1000,efficiency:1});
  near(plan.cost,cost);assert.equal(plan.selected[0].t,T0);
 }
});
test('Handgolden A: 30 kWh, rendement 0,9, 7,36 kW grens: uitgeschreven afleiding',()=>{
 // huis 1000 W: maxAmp=min(32, 40-2-1000/230)=min(32,33,652..)=32 A => 32*230/1000=7,36 kW wandvermogen; gevraagd 11 kW => 7,36.
 // Per uur geleverd aan auto: 7,36*0,9=6,624 kWh. 30/6,624=4,528 => 4 volle uren + 0,528 uur.
 // Prijzen (euro/kWh) uur0..5: .30 .10 .12 .08 .50 .09 => goedkoopste: .08(u3) .09(u5) .10(u1) .12(u2) en 5e = .30(u0) deels.
 // Muurenergie u3,u5,u1,u2 = 4*7,36=29,44 kWh; auto-energie 26,496; rest 3,504 kWh auto = 3,504/0,9=3,8933 kWh muur uit u0 (.30).
 // Kosten = 7,36*(.08+.09+.10+.12) + 3,893333*.30 = 7,36*.39 + 1,168 = 2,8704 + 1,168 = 4,0384.
 const plan=eh17Plan(priceRows([.30,.10,.12,.08,.50,.09]),NOW,dep(6),30,11,'slim',{houseW:1000,efficiency:.9});
 assert.equal(plan.error,null);near(plan.totalKwh,30);
 near(plan.cost,4.0384);
 assert.deepEqual(Array.from(plan.selected,s=>s.t),[0,1,2,3,5].map(i=>T0+i*H));
});
test('Handgolden B: negatieve prijs wordt als eerste gekozen en verlaagt de kosten (betaald om te laden)',()=>{
 // 40 kWh, eff 1, 7 kW. Prijzen: -0.05, .20, .20, .20, .20, .20, .20. 6 slots van 7 = 42 >= 40.
 // Kies alle goedkoopste: -0.05 (7 kWh) + 33 kWh * .20 = -0,35 + 6,6 = 6,25.
 const plan=eh17Plan(priceRows([-.05,.2,.2,.2,.2,.2,.2]),NOW,dep(7),40,7,'slim',{houseW:1000,efficiency:1});
 near(plan.cost,6.25);assert.ok(plan.selected.some(s=>s.price<0));
});
test('Handgolden C: gewijzigde vertrektijd (3 uur eerder) levert minder kWh en een zichtbare rest',()=>{
 const prices=priceRows([.2,.2,.2,.2,.2,.2,.2,.2]);
 const late=eh17Plan(prices,NOW,dep(6),35,7,'slim',{houseW:1000,efficiency:1});
 const early=eh17Plan(prices,NOW,dep(3),35,7,'slim',{houseW:1000,efficiency:1});
 near(late.totalKwh,35);near(late.remaining,0);
 near(early.totalKwh,21);near(early.remaining,14); // 3 uur x 7 kW
 assert.ok(early.selected.every(s=>s.slotEnd<=T0+3*H));
});
test('Onvoldoende laaduren: 40 kWh in 4 uur bij 7 kW = 28 kWh, rest 12 blijft zichtbaar',()=>{
 const p=eh17Plan(priceRows([.1,.2,.3,.4]),NOW,dep(4),40,7,'slim',{houseW:1000,efficiency:1});
 near(p.totalKwh,28);near(p.remaining,12);
});
test('Deeluur: start 15 min na het hele uur geeft 45 min (0,75 uur) in het eerste slot',()=>{
 const p=eh17Plan(priceRows([.1,.5]),new Date(T0+15*60000),dep(2),5,7,'direct',{houseW:1000,efficiency:1});
 near(p.selected[0].kWh,5); // 0,75 h * 7 kW = 5,25 >= 5
 const q=eh17Plan(priceRows([.1,.5]),new Date(T0+15*60000),dep(2),8,7,'direct',{houseW:1000,efficiency:1});
 near(q.selected[0].kWh,5.25);near(q.selected[1].kWh,2.75);
});
test('1x40A-bewaking met eigen formule: wandvermogen nooit boven min(laderlimiet, (40-2-huis/230)*0,23)',()=>{
 const r=rng(40);
 for(let i=0;i<300;i++){
  const house=Math.floor(r()*9000),req=1.4+r()*20,prices=priceRows(Array.from({length:12},()=>+(r()*.5).toFixed(2)));
  const p=eh17Plan(prices,NOW,dep(12),30,req,'slim',{houseW:house,efficiency:.9});
  const maxAmp=Math.min(32,40-2-house/230);
  const lim=Math.min(req,Math.max(0,maxAmp)*0.23);
  if(lim<1.38){assert.ok(p.error,'te weinig ruimte => fout, house '+house);continue;}
  assert.equal(p.error,null);
  for(const s of p.selected){assert.ok(s.wallKw<=lim+1e-9,'wallKw '+s.wallKw+' > '+lim);assert.ok(s.wallKw*1000/230+house/230+2<=40+1e-6||s.wallKw<=32*0.23+1e-9);}
 }
});
test('Hoge woningbelasting (praktijkruimte/oven): 9 kW => geen plan; 6 kW => 4,6 kW wandvermogen',()=>{
 assert.ok(eh17Plan(priceRows([.1,.1,.1,.1]),NOW,dep(4),10,11,'slim',{houseW:9000}).error);
 // 40-2-6000/230=11,913 A => 2,74 kW
 const p=eh17Plan(priceRows([.1,.1,.1,.1,.1,.1]),NOW,dep(6),5,11,'slim',{houseW:6000,efficiency:1});
 near(p.allowedKw,(40-2-6000/230)*0.23);
});
test('Zonne-overschot: kosten = muurenergie x terugleververgoeding (opportuniteit), uren op volgorde van overschot',()=>{
 // huis 1000 W; PV-prognose kW: u0 2.0 u1 5.0 u2 3.0 u3 1.0 => overschot 1,0 4,0 2,0 0,0. Alleen >=1,38 kW telt: u1 (4,0), u2 (2,0).
 // eff 1: u1 geeft 4 kWh, u2 2 kWh; need 5 => u1 4 + u2 1. Kosten = 5 * 0,08 = 0,40.
 const solar=[2,5,3,1].map((pv,i)=>({t:T0+i*H,pv}));
 const p=eh17Plan(priceRows([.2,.2,.2,.2]),NOW,dep(4),5,7,'sun',{houseW:1000,efficiency:1,solar,exportCompensation:.08});
 near(p.totalKwh,5);near(p.cost,.40);
 assert.deepEqual(Array.from(p.selected,s=>s.t),[T0+1*H,T0+2*H]);
 assert.equal(eh17Plan(priceRows([.2,.2]),NOW,dep(2),5,7,'sun',{houseW:1000,efficiency:1,solar,exportCompensation:null}).cost,null);
});
test('Ontbrekende P1 (huis onbekend): 2000 W aangenomen en gemarkeerd; stale/negatief/ontbrekend => geen waarde',()=>{
 const p=eh17Plan(priceRows([.1,.1,.1,.1,.1,.1]),NOW,dep(6),5,11,'slim',{efficiency:1});
 assert.equal(p.houseKnown,false);near(p.allowedKw,(40-2-2000/230)*0.23);
 const mk=(state,ageMs)=>({states:{x:{state,last_updated:new Date(Date.now()-ageMs).toISOString(),attributes:{unit_of_measurement:'W'}}}});
 assert.equal(eh24ChargeReading(mk('1200',60000),'x').watts,1200);
 for(const [s,a,q] of [['1200',11*60000,'stale'],['-5',0,'negative'],['unavailable',0,'invalid'],['unknown',0,'invalid']])assert.equal(eh24ChargeReading(mk(s,a),'x').quality,q,s+'/'+a);
 assert.equal(eh24ChargeReading({states:{}},'x').quality,'missing');
 // onbereikbare laadpaal = geen meting => geen "huidig vermogen"-keuze
 assert.equal(eh24ChargeReading({states:{x:{state:'unavailable',last_updated:new Date().toISOString()}}},'x').watts,null);
});
test('Failsafe onbetrouwbare data: ongeldige behoefte/vermogen/prijseenheid/vertrek in het verleden geven een fout en niets geselecteerd',()=>{
 const pr=priceRows([.1,.1,.1,.1]);
 const bad=[[NOW,dep(-1),10,7],[NOW,'kapot',10,7],[NOW,dep(4),0,7],[NOW,dep(4),101,7],[NOW,dep(4),10,0],[NOW,dep(4),'x',7]];
 for(const [n,d,need,kw] of bad){const p=eh17Plan(pr,n,d,need,kw,'slim',{houseW:500});assert.ok(p.error);assert.equal(p.selected.length,0);}
 const cents=eh17Plan(priceRows([25,30,28,27]),NOW,dep(4),10,7,'slim',{houseW:500});
 assert.match(cents.error,/prijseenheid/);
 assert.equal(eh17Plan(pr,NOW,dep(4),10,7,'pause',{houseW:500}).selected.length,0);
});
test('Dynamische tarieven: een uur zonder prijs wordt overgeslagen en niet als 0 euro aangenomen',()=>{
 const rows=priceRows([.30,.30,.30,.30]);rows.splice(1,1); // uur 1 ontbreekt
 const p=eh17Plan(rows,NOW,dep(4),21,7,'slim',{houseW:1000,efficiency:1});
 assert.ok(!p.selected.some(s=>s.t===T0+H));near(p.totalKwh,21);near(p.cost,21*.30);
});
