'use strict';
// Praktijkverbruik tegenover de buitentemperatuur, en de adviezenlijst. Alle gegevens zijn synthetisch.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const P=require('../agent/predictive/usage-weather.cjs'),A=require('../agent/beta/advice-list.cjs'),W=require('../agent/predictive/weather-drivers.cjs');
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
const U=({practice,...m},channel='practice')=>P.usageWeather({channel,usage:practice,...m});
test('gisteren minder dan normaal bij deze temperatuur geeft goed nieuws, met onderbouwing en vervaltijd',()=>{
  const r=U(make({factor:(_,b)=>b===1?0.65:1}));
  assert.equal(r.day.status,'lower');assert.ok(Math.abs(r.day.diffPct+35)<6,String(r.day.diffPct));assert.ok(Math.abs(r.day.perDegree-0.5)<0.05);
  const [a,...rest]=P.weatherAdvice(r,NOW);assert.equal(rest.length,0);assert.equal(a.tone,'good');assert.equal(a.action,null);
  assert.match(a.title,/^Praktijk gebruikte \d+% minder stroom dan normaal$/);assert.match(a.text,/^Gisteren \d+,\d kWh; normaal is ongeveer \d+,\d kWh bij gemiddeld \d+ °C\.$/);
  assert.match(a.basis,/^59 eerdere dagen vergeleken, test$/);assert.equal(Date.parse(a.validUntil),zonedToUtc(2026,12,1,12,0));assert.equal(a.automaticAction,false);
});
test('een hele week meer verbruik: één advies over de week, met iets om na te kijken',()=>{
  const r=U(make({factor:(_,b)=>b<=7?1.4:1}));assert.equal(r.week.status,'higher');assert.equal(r.week.days,7);
  const a=P.weatherAdvice(r,NOW);assert.equal(a.length,1);assert.equal(a[0].tone,'watch');assert.match(a[0].text,/^De laatste 7 dagen/);assert.ok(a[0].action);
});
test('meer verbruik doordat het kouder is, is geen afwijking; de weekdag telt ook mee',()=>{
  const r=U(make({temp:(d,b)=>b===1?2:3+(b*7%10)}));assert.equal(r.day.status,'normal');assert.deepEqual(P.weatherAdvice(r,NOW),[]);
});
test('gewone schommeling geeft zelden een advies',()=>{
  let hits=0;for(let s=1;s<=60;s++)hits+=P.weatherAdvice(U(make({seed:s*97,noise:1.5})),NOW).length;assert.ok(hits<=5,String(hits));
});
test('te weinig dagen, geen temperatuurinvloed of ongekende kou: geen advies maar de reden',()=>{
  const weinig=U(make({n:12}));assert.equal(weinig.day.status,'learning');assert.match(A.weatherStatus(weinig).text,/^Nog aan het leren: 11 van 21 dagen\.$/);
  const geen=U(make({slope:0,noise:1,factor:(_,b)=>b===1?0.4:1}));assert.equal(geen.day.status,'no_temperature_effect');
  const kou=U(make({temp:(d,b)=>b===1?-12:3+(b*7%10)}));assert.equal(kou.day.status,'outside_range');
  for(const r of [weinig,geen,kou])assert.deepEqual(P.weatherAdvice(r,NOW).filter(a=>/day/.test(a.id)),[]);
});
test('ontbrekende uren worden geen nul: een onvolledige dag telt niet, twee gemiste uren worden naar rato aangevuld',()=>{
  const m=make(),p=localParts(NOW),y=zonedToUtc(p.year,p.month,p.day-1,0,0),vol=P.days(m.practice,m.temperature,NOW).at(-1);
  m.practice.delete(y+3*H);m.practice.delete(y+4*H);const bijna=P.days(m.practice,m.temperature,NOW).at(-1);assert.equal(bijna.date,vol.date);assert.ok(Math.abs(bijna.used-vol.used)<1e-9);
  m.practice.delete(y+5*H);assert.notEqual(P.days(m.practice,m.temperature,NOW).at(-1).date,vol.date);
  assert.equal(U({...make(),now:NOW+6*D}).status,'unavailable');
  assert.equal(U({practice:null,temperature:m.temperature,now:NOW}).status,'unavailable');assert.equal(U({practice:m.practice,temperature:null,now:NOW}).status,'unavailable');
});
test('zomer- en wintertijd: dagen van 23 en 25 uur tellen volledig mee; kerst telt als zondag',()=>{
  for(const [now,uren] of [[zonedToUtc(2026,10,26,12,0),25],[zonedToUtc(2026,3,30,12,0),23]]){const m=make({n:5,now}),d=P.days(m.practice,m.temperature,now);assert.equal(d.length,5);const kwh=[...m.practice].filter(([t])=>dateKey(t)===d.at(-1).date);assert.equal(kwh.length,uren);assert.ok(Math.abs(kwh.reduce((s,x)=>s+x[1],0)-d.at(-1).used)<1e-9);}
  const now=zonedToUtc(2026,12,28,12,0),m=make({now});assert.equal(P.days(m.practice,m.temperature,now).find(d=>d.date==='2026-12-25').dow,0);
});
test('de eigen buitensensor gaat voor; de landelijke temperatuur alleen als de eigen te kort loopt',()=>{
  const m=make({factor:(_,b)=>b===1?0.65:1}),kort=new Map([...m.temperature].filter(([t])=>t>NOW-10*D));
  assert.match(P.bestUsageWeather({channel:'practice',usage:m.practice,own:m.temperature,national:m.temperature,now:NOW}).source,/eigen/);
  const r=P.bestUsageWeather({channel:'practice',usage:m.practice,own:kort,national:m.temperature,now:NOW});assert.match(r.source,/landelijke/);assert.equal(r.day.status,'lower');
  assert.match(P.bestUsageWeather({channel:'practice',usage:m.practice,own:kort,national:null,now:NOW}).source,/eigen/);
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
  const practice=U(make({factor:(_,b)=>b===1?0.65:1})),d=(id,kind,extra={})=>({id,kind,title:'T',reason:'R',action:'A',expiresAt:iso(NOW+D),token:'geheim',...extra});
  const latest=(at=NOW)=>({at:iso(at),patterns:{anomalies:[{channel:'house',watts:3000,usualWatts:425,daysCompared:9,practice:'excluded'},{channel:'practice',watts:2200,usualWatts:300,daysCompared:9}]}});
  const l=A.adviceList({weather:{practice},weatherAt:NOW,now:NOW,latest:latest(),yearComparison:year('practiceImportKwh','kWh',30),decisions:[d('practice-up-w','practice'),d('anomaly-house-1','anomaly'),d('oud','practice',{expiresAt:iso(NOW-1)}),d('v','solar',{supersededBy:'x'}),d('budget-1','budget'),d('charge-1','charge_plan')]});
  assert.deepEqual(l.map(a=>a.id),['anomaly-house','anomaly-practice',`practice-weather-day-2026-11-29`]);assert.ok(!JSON.stringify(l).includes('geheim'));assert.match(l[0].text,/Zonder de praktijkruimte/);
  assert.deepEqual(A.adviceList({now:NOW,latest:latest(NOW-2*H),decisions:[d('anomaly-house-1','anomaly')]}),[],'een melding van eerder verdwijnt');
  assert.deepEqual(A.adviceList({weather:{practice},weatherAt:NOW,now:NOW+2*D}),[]);
  assert.equal(A.adviceList({now:NOW,decisions:Array.from({length:20},(_,i)=>d('s'+i,'solar'))}).length,A.MAX);
  assert.deepEqual(A.adviceList({now:NOW}),[]);assert.equal(A.weatherStatus(null).status,'pending');
});
test('adviezenlijst: alleen gas na correctie krijgt een oordeel; stroom en ongecorrigeerd gas blijven neutraal',()=>{
  const g=x=>A.adviceList({now:NOW,yearComparison:x}),ok=(pct,adj)=>year('gasM3','m³',pct,{weather:{status:'ok',adjustedDiffPct:adj},outdoor:{current:8.7,previous:2.4}});
  const [a,...r]=g(ok(20,-18.2));assert.equal(r.length,0);assert.equal(a.tone,'good');assert.equal(a.title,'Gas deze week: 18% minder dan vorig jaar bij gelijk weer');assert.match(a.text,/Gemeten: 20% meer \(20,0 m³\)\. Buiten was het gemiddeld 8,7 °C, vorig jaar 2,4 °C\.$/);
  const [b]=g(ok(-33,12));assert.equal(b.tone,'info','33% minder gemeten is geen goed nieuws als het weer dat verklaart');assert.match(b.title,/12% meer dan vorig jaar bij gelijk weer/);
  assert.equal(g(ok(-33,25))[0].tone,'watch');assert.match(g(ok(-33,0.2))[0].title,/evenveel als vorig jaar bij gelijk weer/);
  const [c]=g(year('gasM3','m³',-33,{weather:{status:'insufficient'}}));assert.equal(c.tone,'info');assert.match(c.text,/Niet gecorrigeerd voor de buitentemperatuur\./);
  assert.deepEqual(A.adviceList({now:NOW+4*H,yearComparison:year('gasM3','m³',20)}),[],'een oud advies verdwijnt');
  for(const pct of [-68,68]){const [e]=g(year('gridImportKwh','kWh',pct,{outdoor:{current:8.7,previous:2.4}}));assert.equal(e.tone,'info');assert.match(e.text,/Niet gecorrigeerd voor weer en autoladen\. Buiten was het gemiddeld 8,7 °C, vorig jaar 2,4 °C\.$/);}
  const [t]=g(year('gridExportKwh','kWh',-40));assert.equal(t.tone,'info');assert.doesNotMatch(t.text,/gecorrigeerd/);
});
test('gas: minder of meer dan andere dagen bij dezelfde temperatuur, in m³ en zonder dubbel jaaradvies',()=>{
  const g=f=>U(make({factor:(_,b)=>b===1?f:1}),'gas'),[a]=P.weatherAdvice(g(0.7),NOW),[b]=P.weatherAdvice(g(1.4),NOW);
  assert.match(a.title,/^\d+% minder gas dan normaal bij dit weer$/);assert.match(a.text,/m³; normaal is ongeveer/);assert.equal(a.tone,'good');assert.equal(b.tone,'watch');assert.match(b.action,/thermostaat/);
  const l=A.adviceList({weather:{gas:g(0.7),practice:U(make({factor:(_,b)=>b===1?0.65:1}))},weatherAt:NOW,now:NOW,yearComparison:year('gasM3','m³',20)});assert.deepEqual(l.map(x=>x.channel),['gas','practice']);
  assert.deepEqual(A.weatherOverview({gas:g(1)}).map(x=>[x.name,x.status]),[['Gas','normal'],['Verwarmingsgas','pending'],['Praktijk','pending'],['Huis','pending']]);
});
test('huisverbruik komt uit het uurgemiddelde van de vermogenssensor; een onbekende eenheid telt niet',async()=>{
  const {readYearComparison}=require('../agent/beta/year-statistics.cjs');
  const run=async unit=>{let got;await readYearComparison({now:NOW,houseId:'sensor.huis',onData:d=>{got=d.house;},socket:{request:async(t,q)=>t==='recorder/list_statistic_ids'?[{statistic_id:'sensor.huis',statistics_unit_of_measurement:unit}]:{[q.statistic_ids[0]]:[{start:NOW-H,mean:600}]}}});return got;};
  assert.deepEqual([...await run('W')],[[NOW-H,0.6]]);assert.deepEqual([...await run('kW')],[[NOW-H,600]]);assert.equal(await run('Wh'),null);
});
test('Beta: praktijk gaat van het huisverbruik af',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-ph-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const h=make(),p=make({factor:(_,b)=>b===1?3:1}),beta=new BetaPredictive({dir,config:{},history:new History(path.join(dir,'h.json')),clock:()=>NOW}),sum=new Map([...h.practice].map(([t,v])=>[t,v+p.practice.get(t)]));
  beta.judgeWeather({channels:{practiceImportKwh:p.practice},temperature:h.temperature,house:sum});
  assert.equal(beta.usageWeather.house.day.status,'normal');assert.equal(beta.usageWeather.practice.day.status,'higher');
  beta.judgeWeather({channels:{gasM3:h.practice},temperature:h.temperature,house:sum});assert.equal(beta.usageWeather.house.status,'unavailable','zonder praktijkmeting geen oordeel over het huis');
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
