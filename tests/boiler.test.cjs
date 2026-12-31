'use strict';
// Cv-ketel: warmtevraag tegenover gas. Alle reeksen zijn verzonnen; er staan geen echte metingen in.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const B=require('../agent/predictive/boiler.cjs'),{dayStart}=require('../agent/predictive/floor-heating.cjs');
const {readBoiler,BOILER_IDS}=require('../agent/beta/boiler-source.cjs'),{BetaPredictive}=require('../agent/beta/beta-predictive.cjs'),{adviceList}=require('../agent/beta/advice-list.cjs');
const {HomeAssistantReader}=require('../agent/lib.cjs'),{READ_TYPES}=require('../agent/beta/ha-ws-readonly.cjs'),{zonedToUtc,dateKey,localParts}=require('../agent/energy/time.cjs');
const MIN=60e3,H=60*MIN,S=B.STEP,NOW=zonedToUtc(2026,2,11,14,0),iso=t=>new Date(t).toISOString();
const HEAT=0.8/60,WATER=2.7/60;                                             // verzonnen m³ per minuut
const close=(a,b,tol,m='')=>assert.ok(typeof a==='number'&&Math.abs(a-b)<=tol,`${m} ${a} wijkt meer dan ${tol} af van ${b}`);
// plan(d) geeft per dag [{at:'04:43'|minuten, min, gas:'heat'|'water'|'none', demand}]. De meter meldt elke 5 minuten, twee minuten na het hele vijftal.
function sim({now=NOW,days=4,plan,rows=null,gapGas=()=>false,seed=0}={}){
  const from=dayStart(now,days)-8*H,n=Math.round((now-from)/MIN),burn=new Float64Array(n+1),dem=new Uint8Array(n+1),truth={};
  for(let b=days;b>=0;b--){const p=localParts(dayStart(now,b)+12*H),key=dateKey(dayStart(now,b)+12*H);truth[key]={heat:0,water:0};
    for(const e of plan(b)){const [h,m]=e.at.split(':').map(Number),s=Math.round((zonedToUtc(p.year,p.month,p.day,h,m)-from)/MIN);
      for(let i=s;i<s+e.min&&i<n;i++){if(e.demand)dem[i]=1;const r=e.gas==='water'?e.rate||WATER:e.gas==='heat'?HEAT:0;if(r){burn[i]=Math.max(burn[i],r);truth[key][e.gas]+=r;}}}}
  const list=[];let last=null;for(let i=0;i<n;i++){const s=dem[i]?'on':'off';if(s!==last)list.push({state:s,last_changed:iso(from+i*MIN)});last=s;}
  const meter=new Map();let sum=1000,shown=1000;
  for(let i=0;i<n;i++){sum+=burn[i];if(i%5===(2+seed)%5)shown=Math.round(sum*1000)/1000;if(i%5===4&&!gapGas(from+(i-4)*MIN))meter.set(from+(i-4)*MIN,shown);}
  return {rows:rows?rows(list):list,meter,truth,from};
}
const morning={at:'04:43',min:142,gas:'heat',demand:true},shorts=(n,min=5,gas='heat')=>Array.from({length:n},(_,i)=>({at:`${11+Math.floor(i*28/60)}:${String(i*28%60).padStart(2,'0')}`,min,gas,demand:true}));
const shower=(at='22:25',min=10)=>({at,min,gas:'water',demand:false});
const measure=(h,o={})=>B.measureDays({rows:h.rows,meter:h.meter,now:NOW,days:4,...o}),view=(days,o={})=>B.boilerView({stored:days,now:NOW,asOf:iso(NOW),...o});
const Y='2026-02-10',adds=d=>close(d.heatingM3+d.waterM3+d.unclearM3,d.totalM3,1e-9,'de drie delen zijn samen het dagtotaal');

test('lange ochtendbeurt: één start, juiste tijd, alles verwarming',()=>{
  const h=sim({plan:()=>[morning,...shorts(1,30)]}),v=view(measure(h)),y=v.yesterday;assert.equal(v.status,'ok');
  assert.equal(y.starts,2);assert.equal(y.minutes,172);assert.equal(y.firstStart,iso(zonedToUtc(2026,2,10,4,43)));close(y.heatingM3,h.truth[Y].heat,0.02);assert.equal(y.waterM3,0);assert.equal(y.unclearM3,0);adds(y);close(v.rateM3PerHour,0.8,0.05);
  assert.equal(y.cycling,false);assert.equal(v.average.days,4);
});
test('een ander gastempo wordt geleerd en staat niet vast in de code',()=>{
  const h=sim({plan:()=>[morning,...shorts(2,20)]}),half=new Map([...h.meter].map(([t,v])=>[t,1000+(v-1000)/2]));close(view(measure({...h,meter:half})).rateM3PerHour,0.4,0.03);
});
test('pendelen: pas advies bij genoeg korte beurten op meerdere dagen, als controle en zonder oorzaak of besparing',()=>{
  const plan=k=>b=>b&&b<=k?[morning,...shorts(12)]:[morning,...shorts(2,40)],two=view(measure(sim({plan:plan(2)}))),three=view(measure(sim({plan:plan(3)})));
  assert.equal(two.yesterday.shortTurns,12);assert.equal(two.yesterday.starts,13);assert.equal(two.cycling.active,false);assert.deepEqual(B.boilerAdvice(two),[]);
  const [a]=B.boilerAdvice(three);assert.equal(three.cycling.days,3);assert.match(a.title,/3 van de laatste 4/);assert.match(a.text,/niet de vlam.*oorzaak is niet gemeten/);assert.match(a.action,/^Controleer.*aanvoertemperatuur.*ketelvermogen/);assert.match(a.basis,/6 korte beurten/);assert.doesNotMatch(JSON.stringify(a),/bespar|€|euro/i);
  const [b]=adviceList({boiler:[a],now:NOW});for(const k of ['title','text','action','basis'])assert.equal(b[k],a[k],'niet afgekapt: '+k);
  const y=three.yesterday;close(y.heatingM3,142*HEAT+60*HEAT,0.03);adds(y);
});
test('alleen warm water: geen warmtevraag, dus geen starts en geen verwarming',()=>{
  const v=view(measure(sim({plan:()=>[shower('07:30'),shower()]}))),y=v.yesterday;assert.equal(y.starts,0);assert.equal(y.firstStart,null);assert.equal(y.heatingM3,0);close(y.waterM3,20*WATER,0.02);adds(y);
});
test('beide tegelijk: het hoge gasverbruik tijdens warmtevraag is onduidelijk, de rest blijft verwarming',()=>{
  const plan=b=>[morning,...shorts(3),...(b===1?[{at:'06:00',min:12,gas:'water',demand:true}]:[]),shower()],h=sim({plan}),y=view(measure(h)).yesterday;
  close(y.unclearM3,12*WATER,0.12);close(y.waterM3,10*WATER,0.02);close(y.heatingM3,157*HEAT-12*HEAT,0.12);adds(y);assert.equal(y.starts,4);
  for(let seed=0;seed<5;seed++){const z=view(measure(sim({plan,seed}))).yesterday;assert.ok(z.unclearM3>0.4,`meterverschuiving ${seed}: ${z.unclearM3}`);adds(z);}
});
test('warmtevraag zonder gas telt als start maar niet als korte beurt met gas',()=>{
  const y=view(measure(sim({plan:()=>[morning,...shorts(5,20),{at:'15:00',min:4,gas:'none',demand:true},{at:'16:00',min:4,gas:'none',demand:true}]}))).yesterday;assert.equal(y.starts,8);assert.equal(y.withoutGas,2);assert.equal(y.shortTurns,0);
});
test('korte uitval is geen nieuwe start; een lange uitval is onbekend en maakt de dag onvolledig',()=>{
  const drop=(min,state)=>list=>{const a=zonedToUtc(2026,2,10,5,30);return [...list,{state,last_changed:iso(a)},{state:'on',last_changed:iso(a+min*MIN)}].sort((x,y)=>x.last_changed<y.last_changed?-1:1);},plan=()=>[morning,...shorts(2,20)];
  for(const s of ['unavailable','unknown','off']){const y=view(measure(sim({plan,rows:drop(1,s)}))).yesterday;assert.equal(y.starts,3,s);assert.equal(y.minutes,182);assert.equal(y.coverage,1);}
  const y=view(measure(sim({plan,rows:list=>{const a=zonedToUtc(2026,2,10,8,0);return [...list,{state:'unavailable',last_changed:iso(a)},{state:'off',last_changed:iso(a+MIN)}].sort((x,z)=>x.last_changed<z.last_changed?-1:1);}}))).yesterday;assert.equal(y.starts,3);assert.equal(y.coverage,1);
  const long=view(measure(sim({plan:()=>[morning,...shorts(2,20),shower('09:00')],rows:list=>{const a=zonedToUtc(2026,2,10,7,30);return [...list,{state:'unavailable',last_changed:iso(a)},{state:'off',last_changed:iso(a+3*H)}].sort((x,z)=>x.last_changed<z.last_changed?-1:1);}}))).yesterday;
  assert.equal(long.complete,false);close(long.coverage,21/24,0.01);close(long.unclearM3,10*WATER,0.02,'gas zonder bekende stand is niet toe te wijzen');assert.equal(long.waterM3,0);adds(long);
});
test('ontbrekende gasdata: het gat telt één keer in het dagtotaal, als onduidelijk; helemaal geen gas is onbekend, nooit 0',()=>{
  const plan=()=>[morning,...shorts(2,20),shower('09:00')],gap=(a,b)=>t=>t>=zonedToUtc(2026,2,10,a,0)&&t<zonedToUtc(2026,2,10,b,0),h=sim({plan,gapGas:gap(8,12)}),v=view(measure(h)),y=v.yesterday;
  close(y.totalM3,h.truth[Y].heat+h.truth[Y].water,0.02);assert.ok(y.unclearM3>=10*WATER);assert.equal(y.complete,false);assert.equal(v.average.days,3);adds(y);
  const none=view(measure({...h,meter:new Map()}));assert.equal(none.yesterday.totalM3,null);assert.equal(none.yesterday.heatingM3,null);assert.equal(none.yesterday.withoutGas,null);assert.equal(none.yesterday.starts,3);assert.equal(none.status,'learning');assert.equal(none.average,null);
  const noDemand=view(measure({...h,rows:[]})).yesterday;assert.equal(noDemand.starts,null);assert.equal(noDemand.minutes,null);assert.equal(noDemand.heatingM3,null);assert.ok(noDemand.totalM3>2,'het dagtotaal blijft bekend');
  const over=view(measure(sim({plan:()=>[morning,...shorts(2,20),shower('23:55')],gapGas:t=>t>=zonedToUtc(2026,2,9,23,30)&&t<zonedToUtc(2026,2,10,0,30)})));assert.equal(over.yesterday.complete,false);assert.equal(over.days.find(d=>d.date==='2026-02-09').complete,false,'gat over middernacht');
});
test('te weinig beurten: leert nog, zonder verdeling; het dagtotaal is wel bekend',()=>{
  const v=view(measure(sim({plan:b=>b===1?[morning,shower()]:[]})));assert.equal(v.status,'learning');assert.equal(v.yesterday.heatingM3,null);assert.equal(v.yesterday.waterM3,null);assert.ok(v.yesterday.totalM3>2);assert.equal(v.yesterday.starts,1);
});
test('zomer- en wintertijd: 23 en 25 uur, elke beurt één keer; een beurt over middernacht wordt in tijd gesplitst',()=>{
  for(const [y,m,d] of [[2026,3,29],[2026,10,25]]){
    const now=zonedToUtc(y,m,d+1,12,0),h=sim({now,plan:()=>[{at:'23:30',min:60,gas:'heat',demand:true},{at:'06:00',min:60,gas:'heat',demand:true},shower()]}),key=`${y}-${String(m).padStart(2,'0')}-${d}`,out=B.measureDays({rows:h.rows,meter:h.meter,now,days:4}),x=B.boilerView({stored:out,now,asOf:iso(now)}).yesterday;
    assert.equal(x.date,key);assert.equal(x.coverage,1);assert.equal(x.starts,2);assert.equal(x.minutes,120);adds(x);close(x.totalM3,120*HEAT+10*WATER,0.03);assert.equal(localParts(Date.parse(x.firstStart)).hour,6);
    const t=Object.values(out).flatMap(o=>o.turns.map(z=>z.t));assert.equal(new Set(t).size,t.length);
  }
});
test('dagen vervangen, nooit optellen; opgeruimde gegevens verkleinen niets; oude dagen houden hun totaal en verdwijnen na 400 dagen',()=>{
  const h=sim({plan:()=>[morning,...shorts(3),shower()]}),once=B.mergeDays({},measure(h),NOW),twice=B.mergeDays(once,measure(h),NOW);assert.deepEqual(twice,once);
  const purged=B.mergeDays(once,measure({...h,rows:h.rows.filter(r=>Date.parse(r.last_changed)>NOW-2*24*H)}),NOW);assert.deepEqual(purged['2026-02-08'],once['2026-02-08']);
  const y=view(once).yesterday,later=B.mergeDays(once,{},NOW+60*24*H,B.learnRate(once,NOW).rate);assert.deepEqual(later[Y].final,{...y,showers:{...y.showers,list:[]}});assert.equal(later[Y].inside,undefined);assert.deepEqual(B.mergeDays(once,{},NOW+500*24*H),{});
});
// ---- Douches (rate in m³ per minuut; 270 liter per m³)
const flow=(l,at,min)=>({at,min,gas:'water',demand:false,rate:l/270}),wash=(list,o={})=>view(measure(sim({plan:b=>b===1?[morning,...shorts(3),...list]:[morning,...shorts(3)],...o}))).yesterday.showers;
test('douche: herkend met tijdstip en een duur waar de echte duur in valt, bij elke meterverschuiving',()=>{
  for(const l of [8,10,12])for(const min of [6,9,15])for(let seed=0;seed<5;seed++){const s=wash([flow(l,'21:03',min)],{seed}),x=s.list[0],m=`${l} l/min ${min} min ${seed}`;assert.equal(s.count,1,m);assert.equal(s.possible,0);assert.ok(x.minMinutes-0.6<=min&&min<=x.maxMinutes+0.6,`${m}: ${x.minMinutes}-${x.maxMinutes}`);assert.ok(Math.abs(Date.parse(x.t)-zonedToUtc(2026,2,10,21,3))<=6*MIN,m);close(x.litres,l*min,6);}
});
test('kort warm water is geen douche; een klein sudderend verbruik ook niet; zonder warm water is het aantal echt 0',()=>{
  const s=wash([flow(8,'08:00',1),flow(6,'13:30',2),flow(0.6,'20:00',90)]);assert.equal(s.count,0);assert.equal(s.short,3);assert.equal(wash([]).count,0);assert.equal(wash([]).short,0);
});
test('twee douches: apart bij genoeg tijd ertussen, direct na elkaar samen één met een langere duur',()=>{
  assert.equal(wash([flow(10,'21:00',8),flow(10,'21:30',8)]).count,2);const s=wash([flow(10,'21:00',14),flow(10,'21:15',14)]);assert.equal(s.count,1);assert.equal(s.list[0].long,true);
});
test('meter die een keer te laat meldt splitst een douche niet',()=>{
  const h=sim({plan:b=>b===1?[morning,...shorts(3),flow(10,'21:00',14)]:[morning,...shorts(3)]}),t=zonedToUtc(2026,2,10,21,5);h.meter.set(t,h.meter.get(t-S));const s=view(measure(h)).yesterday.showers;assert.equal(s.count,1);assert.ok(s.list[0].minMinutes<=14&&s.list[0].maxMinutes>=14);
});
test('douche tijdens verwarmen is hooguit mogelijk; loopt hij door in de warmtevraag, dan telt hij één keer',()=>{
  const a=wash([{at:'06:00',min:12,gas:'water',demand:true}]);assert.equal(a.count,0);assert.equal(a.possible,1);
  const b=wash([{at:'19:00',min:12,gas:'water',demand:false},{at:'19:08',min:40,gas:'heat',demand:true}]);assert.equal(b.count,1);assert.equal(b.possible,0);assert.ok(b.list[0].maxMinutes>=11);
});
test('douche over middernacht telt op de begindag; een lopende douche nog niet; zonder warmtevraag of gas onbekend, nooit 0',()=>{
  const d=measure(sim({plan:b=>b===1?[morning,...shorts(3),flow(10,'23:55',12)]:[morning,...shorts(3)]})),v=view(d);assert.equal(v.yesterday.showers.count,1);assert.equal(v.today.showers.count,0);
  assert.equal(view(measure(sim({plan:b=>b?[]:[flow(10,'13:40',30)]}))).today.showers.count,0);
  const h=sim({plan:()=>[shower()]});assert.equal(view(measure({...h,rows:[]})).yesterday.showers,null);assert.equal(view(measure({...h,meter:new Map()})).yesterday.showers,null);
});
test('van oude dagen blijven aantallen over, geen douchetijden',()=>{
  const once=B.mergeDays({},measure(sim({plan:()=>[morning,...shorts(3),shower()]})),NOW),later=B.mergeDays(once,{},NOW+60*24*H,1);assert.equal(later[Y].final.showers.count,1);assert.deepEqual(later[Y].final.showers.list,[]);
});
// ---- Lezer en Beta
const socket=(meter,o={})=>({calls:[],async request(type,p){assert.ok(READ_TYPES.has(type));this.calls.push([type,p]);return type.endsWith('ids')?(o.none?[]:[{statistic_id:BOILER_IDS.gas,statistics_unit_of_measurement:o.unit||'m³'}]):{[BOILER_IDS.gas]:[...meter].filter(([t])=>t>=Date.parse(p.start_time)).map(([t,sum])=>({start:t,sum}))};}});
// Bootst /api/history/period na: de eerste rij is de stand bij het begin, daarna alleen state en last_changed.
const ha=(rows,seen=[])=>new HomeAssistantReader('http://ha:8123','test-token',async(url,init)=>{const u=new URL(url);seen.push([init.method,u.pathname]);const a=Date.parse(decodeURIComponent(u.pathname.split('/').pop())),b=Date.parse(u.searchParams.get('end_time')),before=rows.filter(r=>Date.parse(r.last_changed)<=a).at(-1);
  const list=[...(before?[{...before,last_changed:iso(a)}]:[]),...rows.filter(r=>Date.parse(r.last_changed)>a&&Date.parse(r.last_changed)<b)];return {ok:true,json:async()=>list.length?[list.map((r,i)=>i?r:{entity_id:BOILER_IDS.demand,...r})]:[]};});
test('lezer: alleen GET en de twee bestaande leesopdrachten; ontbrekende bronnen worden genoemd',async()=>{
  const h=sim({plan:()=>[morning]}),seen=[],s=socket(h.meter),r=await readBoiler({socket:s,reader:ha(h.rows,seen),from:h.from,now:NOW});
  assert.equal(READ_TYPES.size,2,'de lijst met toegestane opdrachten is niet uitgebreid');assert.ok(seen.length>=4&&seen.every(([m,p])=>m==='GET'&&p.startsWith('/api/history/period/')));assert.deepEqual(r.problems,[]);assert.equal(s.calls[1][1].period,'5minute');
  assert.deepEqual(B.demandSegments(r.rows,h.from,NOW),B.demandSegments(h.rows,h.from,NOW),'per dag opgevraagd geeft dezelfde beurten');
  const bad=await readBoiler({socket:socket(h.meter,{unit:'ft³'}),reader:ha([]),from:h.from,now:NOW});assert.equal(bad.meter.size,0);assert.match(bad.problems.join(),/geen geschiedenis.*eenheid ft³/);
});
const beta=(dir,now=NOW)=>new BetaPredictive({dir,config:{entities:{}},history:{data:{hours:{},months:{}}},clock:()=>now});
test('Beta: een herstart telt niets dubbel, een storing laat de dagen staan en een kapot bestand stopt de app niet',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-ketel-')),h=sim({days:10,plan:b=>b?[morning,...shorts(12),shower()]:[]}),a=beta(dir);assert.equal(a.boilerView().status,'learning');
  await a.refreshBoiler(socket(h.meter),ha(h.rows));assert.equal(a.boilerError,null);const one=a.boilerView();assert.equal(one.average.days,10);
  const b=beta(dir);assert.deepEqual(b.boilerView(),one);await b.refreshBoiler(socket(h.meter),ha(h.rows));assert.deepEqual(b.boilerView().days,one.days);
  await b.refreshBoiler(socket(h.meter),{history:async()=>{throw Error('HTTP 500');}});assert.match(b.boilerView().error,/HTTP 500/);assert.deepEqual(b.boilerView().days,one.days);
  assert.ok(b.advice([]).advice.some(x=>x.id==='boiler-cycling'));assert.ok(b.payload().boiler.yesterday);fs.writeFileSync(path.join(dir,'beta-boiler.json'),'{kapot');assert.equal(beta(dir).boilerView().asOf,null);
});
test('verwarmingsgas tegenover buitentemperatuur: extra warm water geeft geen melding, extra verwarmen wel',()=>{
  const {usageWeather}=require('../agent/predictive/usage-weather.cjs'),run=last=>{
    const stored={},temperature=new Map();for(let b=60;b>=1;b--){const from=dayStart(NOW,b),end=dayStart(NOW,b-1),c=4+4*Math.sin(b),heat=0.3*(18-c)*(b===1?last.heat:1);for(let t=from;t<end;t+=H)temperature.set(t,c);
      stored[dateKey(from+12*H)]={from,final:{date:dateKey(from+12*H),complete:true,heatingM3:heat,waterM3:b===1?last.water:1,unclearM3:last.unclear&&b===1?last.unclear:0}};}
    return {temperature,usage:B.heatingUsage(stored,1)};};
  const judge=o=>usageWeather({channel:'heating',now:NOW,...run(o)});assert.equal(judge({heat:1,water:6}).day.status,'normal');const more=judge({heat:1.5,water:1});assert.equal(more.day.status,'higher');
  assert.equal(run({heat:1,water:1,unclear:3}).usage.has(dayStart(NOW,1)),false,'dag met veel onduidelijk gas telt niet mee');
  const gas={...more,channel:'gas'},list=w=>adviceList({weather:w,weatherAt:NOW,now:NOW}).map(a=>a.channel);assert.deepEqual(list({gas,heating:more}),['heating']);assert.deepEqual(list({gas}),['gas'],'zolang verwarming nog leert blijft het oordeel over al het gas');
});
