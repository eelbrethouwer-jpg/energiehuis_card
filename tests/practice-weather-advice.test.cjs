'use strict';
// Praktijkverbruik tegenover de buitentemperatuur, en de adviezenlijst. Alle gegevens zijn synthetisch.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const P=require('../agent/predictive/practice-weather.cjs'),A=require('../agent/beta/advice-list.cjs'),W=require('../agent/predictive/weather-drivers.cjs');
const {writeAdviceSnapshot}=require('../agent/beta/year-export.cjs'),{BetaPredictive}=require('../agent/beta/beta-predictive.cjs'),{History}=require('../agent/energy/history.cjs');
const {zonedToUtc,localParts,dateKey}=require('../agent/energy/time.cjs');
const H=3600e3,D=24*H,NOW=zonedToUtc(2026,11,30,12,0);                    // maandag
const rng=s=>()=>(s=s*16807%2147483647)/2147483647;
// Per lokale dag: werkdag 4 kWh vast, weekend 1 kWh, plus 0,5 kWh per graaddag. factor(date) verandert het verbruik.
function make({n=60,now=NOW,factor=()=>1,slope=0.5,noise=0.3,temp=null,seed=7}={}){
  const r=rng(seed),practice=new Map(),temperature=new Map(),p=localParts(now);
  for(let b=n;b>=0;b--){
    const a=zonedToUtc(p.year,p.month,p.day-b,0,0),e=zonedToUtc(p.year,p.month,p.day-b+1,0,0),date=dateKey(a+12*H),q=localParts(a+12*H),dow=new Date(Date.UTC(q.year,q.month-1,q.day)).getUTCDay();
    const c=temp?temp(date,b):2+r()*10,hours=(e-a)/H,kwh=((dow%6?4:1)+slope*Math.max(0,18-c)+(r()-0.5)*2*noise)*factor(date,b);
    for(let t=a;t<e&&t<now;t+=H){practice.set(t,kwh/hours);temperature.set(t,c);}
  }
  return {practice,temperature,now,source:'test'};
}
test('gisteren minder dan normaal bij deze temperatuur geeft goed nieuws, met onderbouwing en vervaltijd',()=>{
  const r=P.practiceWeather(make({factor:(_,b)=>b===1?0.65:1}));
  assert.equal(r.day.status,'lower');assert.ok(Math.abs(r.day.diffPct+35)<6,String(r.day.diffPct));assert.ok(Math.abs(r.day.kwhPerDegree-0.5)<0.05);
  const [a,...rest]=P.practiceAdvice(r,NOW);assert.equal(rest.length,0);assert.equal(a.tone,'good');assert.equal(a.action,null);
  assert.match(a.title,/^Praktijk gebruikte \d+% minder stroom dan normaal$/);assert.match(a.text,/^Gisteren \d+,\d kWh; normaal is ongeveer \d+,\d kWh bij gemiddeld \d+ °C\.$/);
  assert.match(a.basis,/^59 eerdere dagen vergeleken, test$/);assert.equal(Date.parse(a.validUntil),zonedToUtc(2026,12,1,12,0));assert.equal(a.automaticAction,false);
});
test('een hele week meer verbruik: één advies over de week, met iets om na te kijken',()=>{
  const r=P.practiceWeather(make({factor:(_,b)=>b<=7?1.4:1}));assert.equal(r.week.status,'higher');assert.equal(r.week.days,7);
  const a=P.practiceAdvice(r,NOW);assert.equal(a.length,1);assert.equal(a[0].tone,'watch');assert.match(a[0].text,/^De laatste 7 dagen/);assert.ok(a[0].action);
});
test('meer verbruik doordat het kouder is, is geen afwijking; de weekdag telt ook mee',()=>{
  const r=P.practiceWeather(make({temp:(d,b)=>b===1?2:3+(b*7%10)}));assert.equal(r.day.status,'normal');assert.deepEqual(P.practiceAdvice(r,NOW),[]);
});
test('gewone schommeling geeft zelden een advies',()=>{
  let hits=0;for(let s=1;s<=60;s++)hits+=P.practiceAdvice(P.practiceWeather(make({seed:s*97,noise:1.5})),NOW).length;assert.ok(hits<=5,String(hits));
});
test('te weinig dagen, geen temperatuurinvloed of ongekende kou: geen advies maar de reden',()=>{
  const weinig=P.practiceWeather(make({n:12}));assert.equal(weinig.day.status,'learning');assert.match(A.practiceStatus(weinig).text,/^Nog aan het leren: 11 van 21 dagen\.$/);
  const geen=P.practiceWeather(make({slope:0,noise:1,factor:(_,b)=>b===1?0.4:1}));assert.equal(geen.day.status,'no_temperature_effect');
  const kou=P.practiceWeather(make({temp:(d,b)=>b===1?-12:3+(b*7%10)}));assert.equal(kou.day.status,'outside_range');
  for(const r of [weinig,geen,kou])assert.deepEqual(P.practiceAdvice(r,NOW).filter(a=>/day/.test(a.id)),[]);
});
test('ontbrekende uren worden geen nul: een onvolledige dag telt niet, twee gemiste uren worden naar rato aangevuld',()=>{
  const m=make(),p=localParts(NOW),y=zonedToUtc(p.year,p.month,p.day-1,0,0),vol=P.days(m.practice,m.temperature,NOW).at(-1);
  m.practice.delete(y+3*H);m.practice.delete(y+4*H);const bijna=P.days(m.practice,m.temperature,NOW).at(-1);assert.equal(bijna.date,vol.date);assert.ok(Math.abs(bijna.kwh-vol.kwh)<1e-9);
  m.practice.delete(y+5*H);assert.notEqual(P.days(m.practice,m.temperature,NOW).at(-1).date,vol.date);
  assert.equal(P.practiceWeather({...make(),now:NOW+6*D}).status,'unavailable');
  assert.equal(P.practiceWeather({practice:null,temperature:m.temperature,now:NOW}).status,'unavailable');assert.equal(P.practiceWeather({practice:m.practice,temperature:null,now:NOW}).status,'unavailable');
});
test('zomer- en wintertijd: dagen van 23 en 25 uur tellen volledig mee; kerst telt als zondag',()=>{
  for(const [now,uren] of [[zonedToUtc(2026,10,26,12,0),25],[zonedToUtc(2026,3,30,12,0),23]]){const m=make({n:5,now}),d=P.days(m.practice,m.temperature,now);assert.equal(d.length,5);const kwh=[...m.practice].filter(([t])=>dateKey(t)===d.at(-1).date);assert.equal(kwh.length,uren);assert.ok(Math.abs(kwh.reduce((s,x)=>s+x[1],0)-d.at(-1).kwh)<1e-9);}
  const now=zonedToUtc(2026,12,28,12,0),m=make({now});assert.equal(P.days(m.practice,m.temperature,now).find(d=>d.date==='2026-12-25').dow,0);
});
test('de eigen buitensensor gaat voor; de landelijke temperatuur alleen als de eigen te kort loopt',()=>{
  const m=make({factor:(_,b)=>b===1?0.65:1}),kort=new Map([...m.temperature].filter(([t])=>t>NOW-10*D));
  assert.match(P.bestPracticeWeather({practice:m.practice,own:m.temperature,national:m.temperature,now:NOW}).source,/eigen/);
  const r=P.bestPracticeWeather({practice:m.practice,own:kort,national:m.temperature,now:NOW});assert.match(r.source,/landelijke/);assert.equal(r.day.status,'lower');
  assert.match(P.bestPracticeWeather({practice:m.practice,own:kort,national:null,now:NOW}).source,/eigen/);
});
test('weerantwoord: temperatuur alleen voor verstreken uren en optioneel',()=>{
  const time=[0,1,2,3].map(i=>(NOW+(i-1)*H)/1000),site=()=>({hourly:{time,...Object.fromEntries(W.VARS.map(v=>[v,time.map(()=>5)])),temperature_2m:[4,6,8,9]}}),body=W.POINTS.map(site);
  assert.deepEqual(W.parseWeather(body,NOW).temperature,{[NOW-H]:4,[NOW]:6});
  body[3].hourly.temperature_2m[0]=null;assert.deepEqual(Object.keys(W.parseWeather(body,NOW).temperature),[String(NOW)]);
  for(const s of body)delete s.hourly.temperature_2m;const zonder=W.parseWeather(body,NOW);assert.deepEqual(zonder.temperature,{});assert.ok(Object.keys(zonder.hours).length);
  assert.match(W.weatherUrl(),/temperature_2m/);
});
const iso=t=>new Date(t).toISOString();
const year=(channel,unit,diffPct,extra={})=>({at:iso(NOW),advice:[{channel,period:'week'},{channel,period:'month'}],comparison:{channels:{[channel]:{unit,available:true,periods:['week','month'].map(period=>({period,label:period==='week'?'deze week':'deze maand',status:'ok',diffPct,diffValue:diffPct,comparedHours:100,elapsedHours:110,...extra}))}}}});
test('adviezenlijst: alleen geldig, niet dubbel, begrensd en zonder extra velden',()=>{
  const practice=P.practiceWeather(make({factor:(_,b)=>b===1?0.65:1})),d=(id,kind,extra={})=>({id,kind,title:'T',reason:'R',action:'A',expiresAt:iso(NOW+D),token:'geheim',...extra});
  const l=A.adviceList({practice,practiceAt:NOW,now:NOW,yearComparison:year('practiceImportKwh','kWh',30),decisions:[d('practice-up-w','practice'),d('anomaly-house-1','anomaly'),d('anomaly-practice-1','anomaly'),d('oud','anomaly',{expiresAt:iso(NOW-1)}),d('v','solar',{supersededBy:'x'}),d('budget-1','budget'),d('charge-1','charge_plan')]});
  assert.deepEqual(l.map(a=>a.id),['anomaly-house-1','anomaly-practice-1',`practice-weather-day-2026-11-29`]);assert.ok(!JSON.stringify(l).includes('geheim'));
  assert.deepEqual(A.adviceList({practice,practiceAt:NOW,now:NOW+2*D}),[]);
  assert.equal(A.adviceList({now:NOW,decisions:Array.from({length:20},(_,i)=>d('s'+i,'solar'))}).length,A.MAX);
  assert.deepEqual(A.adviceList({now:NOW}),[]);assert.equal(A.practiceStatus(null).status,'pending');
});
test('adviezenlijst: gas noemt of er voor de kou is gecorrigeerd en het gecorrigeerde cijfer bepaalt goed of let op',()=>{
  const g=x=>A.adviceList({now:NOW,yearComparison:x});
  const [a,...r]=g(year('gasM3','m³',20,{weather:{status:'ok',adjustedDiffPct:-8.2}}));assert.equal(r.length,0);assert.equal(a.tone,'good');assert.match(a.title,/^Gas deze week: 20% meer dan vorig jaar$/);assert.match(a.text,/Gecorrigeerd voor de kou: 8% minder\./);
  assert.match(g(year('gasM3','m³',20,{weather:{status:'insufficient'}}))[0].text,/Niet gecorrigeerd/);assert.deepEqual(A.adviceList({now:NOW+4*H,yearComparison:year('gasM3','m³',20)}),[]);
});
test('Beta: oordeel uit de uurstatistieken, zonder uurreeksen in de uitkomst',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-pw-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const m=make({factor:(_,b)=>b===1?0.65:1}),beta=new BetaPredictive({dir,config:{},history:new History(path.join(dir,'h.json')),clock:()=>NOW});
  assert.equal(beta.advice([]).practiceWeather.status,'pending');
  beta.setWeather({fetchedAt:NOW,hours:{},temperature:Object.fromEntries(m.temperature)});
  const ids={'sensor.praktijkruimte_kwh_meter_energie_import':'kWh'};let sum=0;const start=Math.min(...m.practice.keys()),rows=[{start:start-H,sum:0},...[...m.practice].map(([t,v])=>({start:t,sum:sum+=v}))];
  const socket={request:async(type,q)=>type==='recorder/list_statistic_ids'?Object.entries(ids).map(([statistic_id,u])=>({statistic_id,statistics_unit_of_measurement:u})):{[q.statistic_ids[0]]:rows}};
  const cmp=await beta.refreshYearComparison(socket);assert.ok(!('channels' in cmp));
  const out=beta.advice([]);assert.equal(out.practiceWeather.status,'lower');assert.equal(out.advice[0].channel,'practice');assert.match(out.advice[0].basis,/landelijke/);
  await beta.refreshYearComparison({request:async()=>{throw Error('weg');}});assert.equal(beta.advice([]).advice.length,1,'storing: geldig oordeel blijft staan');
});
test('HA-integratie: toont alleen geldige adviezen en weigert een oud bestand',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-adv-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'share','a.json'),tip=(id,at)=>({id,title:id,validUntil:iso(at),geheim:'x'});writeAdviceSnapshot({advice:[tip('geldig',NOW+D),tip('verlopen',NOW-1)],practiceWeather:{status:'normal'}},file,NOW);
  assert.deepEqual(fs.readdirSync(path.dirname(file)),['a.json']);
  const py=now=>spawnSync('python3',['-c',`import sys,json;sys.dont_write_bytecode=True;sys.path.insert(0,sys.argv[1]);import bridge;from pathlib import Path;print(json.dumps(bridge.read_advice_snapshot(Path(sys.argv[2]),bridge._moment(sys.argv[3]))))`,path.join(__dirname,'../custom_components/energiehuis_energy_agent'),file,iso(now)],{encoding:'utf8'});
  if(py(NOW).error)return t.skip('python3 ontbreekt');
  const out=JSON.parse(py(NOW).stdout);assert.deepEqual(out.advice.map(a=>a.id),['geldig']);assert.ok(!JSON.stringify(out).includes('geheim'));
  assert.match(py(NOW+3*H).stderr,/snapshot too old/);
});
