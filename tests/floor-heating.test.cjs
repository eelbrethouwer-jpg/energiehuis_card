'use strict';
// Vloerverwarming: temperatuur tegenover stroomverbruik. Alle reeksen zijn verzonnen (nagebootst per minuut, daarna gemiddeld per 5 minuten); er staan geen echte metingen in.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const F=require('../agent/predictive/floor-heating.cjs');
const {readFloorSeries,TEMPERATURE_IDS}=require('../agent/beta/floor-statistics.cjs');
const {BetaPredictive}=require('../agent/beta/beta-predictive.cjs');
const {adviceList}=require('../agent/beta/advice-list.cjs');
const {zonedToUtc,dateKey}=require('../agent/energy/time.cjs');
const MIN=60e3,H=60*MIN,DAY=24*H,S=F.STEP;
const NOW=zonedToUtc(2026,2,11,14,0);
const rng=seed=>()=>{seed=(seed*1664525+1013904223)%4294967296;return seed/4294967296-0.5;};
const close=(a,b,tol,m)=>assert.ok(Math.abs(a-b)<=tol,`${m||''} ${a} wijkt meer dan ${tol} af van ${b}`);
// Huis met badkamervloer (watt W, minutes minuten, elke every minuten) en praktijk met verwarmingsblokken en een ander apparaat.
function house({now=NOW,days=4,every=135,watt=800,minutes=14,set=18,noiseC=0.06,noiseW=60,sun=false,charge=null,extra=()=>0,practiceSet=14,blocks=true,practiceRises=true,seed=7}={}){
  const r=rng(seed),from=F.dayStart(now,days)-8*H,n=Math.round((now-from)/S),out={net:new Map(),solar:new Map(),charger:new Map(),practice:new Map(),bathroomTemp:new Map(),bathroomSet:new Map(),practiceTemp:new Map(),practiceSet:new Map()},starts=[];
  const everyAt=t=>typeof every==='function'?every(t):every,setAt=t=>typeof set==='function'?set(t):set;
  let next=from+40*MIN,on=-Infinity;
  for(let i=0;i<n;i++){
    const t=from+i*S,a={bath:0,temp:0,pr:0,pt:0,ch:0,so:0,ex:0};
    for(let k=0;k<5;k++){
      const m=t+k*MIN;if(m>=next){on=next;starts.push(on);next+=everyAt(on)*MIN;}
      const since=(m-on)/MIN,cycle=(next-on)/MIN;
      a.bath+=since<minutes?watt:0;a.temp+=since<5?-0.1:since<30?-0.1+0.5*(since-5)/25:0.4-0.5*(since-30)/(cycle-30);
      const hour=(((m-from)/MIN)%360+360)%360,heat=blocks&&hour<90,other=hour>=200&&hour<230;                                          // elke 6 uur 1,5 uur verwarmen; later 30 minuten iets anders
      a.pr+=40+(heat?2180:0)+(other?1350:0);a.pt+=practiceRises?(hour<90?hour/90:1-(hour-90)/270):0;
      a.ch+=charge&&charge(m)?7200:0;a.so+=sun?Math.max(0,3000*Math.sin((((m-zonedToUtc(2026,2,1,8,0))/H)%24)/9*Math.PI))*((((m-zonedToUtc(2026,2,1,8,0))/H)%24)<9?1:0):0;a.ex+=extra(m);
    }
    const v=x=>x/5,base=250+noiseW*r();
    out.practice.set(t,v(a.pr));out.charger.set(t,v(a.ch));out.solar.set(t,v(a.so));out.net.set(t,base+v(a.bath)+v(a.ex)+v(a.pr)+v(a.ch)-v(a.so));
    out.bathroomTemp.set(t,setAt(t)+v(a.temp)+noiseC*2*r());out.bathroomSet.set(t,setAt(t));out.practiceTemp.set(t,16+v(a.pt)+noiseC*2*r());out.practiceSet.set(t,practiceSet);
  }
  return {series:out,starts,from};
}
const measure=(h,o={})=>F.measureDays({series:h.series,now:NOW,days:4,priceAt:()=>0.25,...o});
const view=(days,o={})=>F.floorView({stored:days,now:NOW,asOf:new Date(NOW).toISOString(),...o});
const startsOn=(h,date)=>h.starts.filter(t=>dateKey(t)===date).length;

test('schone cycli: aantal, vermogen, minuten, kWh en kosten kloppen met de nagebootste vloer', () => {
  const h=house(),v=view(measure(h)),y=v.yesterday,n=startsOn(h,'2026-02-10');
  assert.equal(v.status,'ok');close(v.cycle.w,800,60,'vermogen');close(v.cycle.minutes,14,1.5,'minuten');close(v.cycle.kwh,0.187,0.015,'kWh per cyclus');
  assert.equal(y.cycles,n);assert.equal(y.disturbed,0);assert.equal(y.unknown,0);close(y.kwh,n*0.1867,0.1,'dagtotaal');close(y.costEur,y.kwh*0.25,0.01);
  assert.ok(y.low<=y.kwh&&y.kwh<=y.high&&y.low>0,'bandbreedte rond de schatting');assert.equal(v.average.days,4);
});
test('een ander vermogen wordt geleerd en staat niet vast in de code', () => {
  const v=view(measure(house({watt:1400,minutes:12})));close(v.cycle.w,1400,90);close(v.cycle.kwh,0.28,0.02);
});
test('verstoorde cyclus: telt mee met de mediaan van schone cycli en staat apart vermeld', () => {
  const clean=house(),hit=clean.starts.filter(t=>dateKey(t)==='2026-02-10').slice(3,5),kettle=m=>hit.some(t=>m>=t+6*MIN&&m<t+60*MIN)?2600+900*Math.sin(m/MIN/3):0;
  const v=view(measure(house({extra:kettle}))),y=v.yesterday,c=view(measure(clean)).yesterday;
  assert.equal(y.disturbed,2);assert.equal(y.cycles,c.cycles);close(y.kwh,c.kwh,0.08);assert.ok(y.high-y.low>c.high-c.low-1e-9,'bredere band');
});
test('een vermogenssprong zonder temperatuurstijging is geen cyclus, en andersom ook niet', () => {
  const h=house(),flat=new Map([...h.series.bathroomTemp].map(([t])=>[t,17.95])),a=measure({series:{...h.series,bathroomTemp:flat}});
  assert.equal(a['2026-02-10'].bathroom.cycles.length,0);
  const idle=house({watt:0}),b=measure(idle);assert.equal(b['2026-02-10'].bathroom.cycles.filter(c=>c.kind==='clean').length,0);
  assert.equal(F.measureDays({series:idle.series,now:NOW,days:4,learnedW:800})['2026-02-10'].bathroom.cycles.length,0,'warmte zonder stroom');
});
test('laadpaal aan: laden verandert het badkamerverbruik niet', () => {
  const charge=m=>{const h=(m-zonedToUtc(2026,2,10,0,0))/H;return h>=1&&h<6;},a=view(measure(house({charge}))).yesterday,b=view(measure(house())).yesterday;
  assert.equal(a.cycles,b.cycles);close(a.kwh,b.kwh,0.05);
});
test('zon: opwek wordt opgeteld; zonder zonmeting is overdag onbekend en alleen het donker telt als 0', () => {
  const h=house({sun:true}),a=view(measure(h)).yesterday,b=view(measure(house())).yesterday;assert.equal(a.cycles,b.cycles);close(a.kwh,b.kwh,0.1);
  const s=new Map([...h.series.solar].filter(([,v])=>v>0)),night=view(measure({series:{...h.series,solar:s}})).yesterday;
  assert.ok(night.coverage>0.9,'omvormer die alleen in het donker zwijgt');
  const none=measure({series:{...h.series,solar:undefined}})['2026-02-10'].bathroom.coverage;assert.ok(none>0.4&&none<0.7,`zonder zonnesensor blijft de dag onbekend: ${none}`);
});
test('ontbrekende data blijft zichtbaar ontbreken: lagere dekking, geen dagtotaal in het gemiddelde en geen 0', () => {
  const h=house(),gap=t=>t>=zonedToUtc(2026,2,10,6,0)&&t<zonedToUtc(2026,2,10,14,0),cut=m=>new Map([...m].filter(([t])=>!gap(t)));
  const v=view(measure({series:{...h.series,net:cut(h.series.net)}})),y=v.yesterday,full=view(measure(h)).yesterday;
  close(y.coverage,16/24,0.02);assert.equal(y.complete,false);assert.ok(y.unknown>=2,'stijging zonder stroommeting');assert.ok(y.cycles<full.cycles);assert.equal(v.average.days,3);assert.equal(v.comparison.status,'unavailable');
  assert.ok(y.high>=y.kwh+y.unknown*v.cycle.high-1e-9,'de bovengrens houdt rekening met gemiste cycli');
  const none=view(measure({series:{...h.series,bathroomTemp:undefined}}));assert.equal(none.yesterday.kwh,null);assert.equal(none.yesterday.cycles,null);assert.equal(none.status,'learning');
});
test('te weinig data: leert nog, geen verbruik en geen advies', () => {
  const h=house(),late=new Map([...h.series.bathroomTemp].filter(([t])=>t>=NOW-6*H)),v=view(measure({series:{...h.series,bathroomTemp:late}}));
  assert.equal(v.status,'learning');assert.equal(v.today.kwh,null);assert.equal(v.average,null);assert.ok(v.cyclesSeen<v.cyclesNeeded);
  assert.equal(F.floorAdvice(v).filter(a=>a.channel==='bathroom').length,0);assert.deepEqual(F.floorAdvice(view({},{asOf:null})),[]);
});
test('ruis: zonder verwarming maakt ruis geen cycli; met ruis blijft het aantal kloppen', () => {
  const quiet=house({watt:0}),r=rng(3),noise=new Map([...quiet.series.bathroomTemp].map(([t])=>[t,18+0.2*r()]));
  assert.equal(measure({series:{...quiet.series,bathroomTemp:noise}})['2026-02-10'].bathroom.cycles.length,0);
  for(const seed of [1,2,3,4,5]){const h=house({noiseC:0.1,noiseW:160,seed}),y=view(measure(h)).yesterday,n=startsOn(h,'2026-02-10');assert.ok(Math.abs(y.cycles-n)<=1,`seed ${seed}: ${y.cycles} van ${n}`);close(y.kwh,n*0.187,0.3);}
});
test('zomer- en wintertijd: dagen van 23 en 25 uur zijn volledig en tellen elke cyclus één keer', () => {
  for(const [y,m,d,hours] of [[2026,3,29,23],[2026,10,25,25]]){
    const now=zonedToUtc(y,m,d+1,12,0),h=house({now}),key=`${y}-${String(m).padStart(2,'0')}-${d}`,out=F.measureDays({series:h.series,now,days:4,priceAt:()=>0.25}),x=F.floorView({stored:out,now,asOf:new Date(now).toISOString()}).yesterday;
    assert.equal(x.date,key);assert.equal(F.dayStart(now,0)-F.dayStart(now,1),hours*H);assert.equal(x.coverage,1);assert.equal(x.cycles,startsOn(h,key));
    const all=Object.values(out).flatMap(o=>o.bathroom.cycles.map(c=>c.t));assert.equal(new Set(all).size,all.length);
  }
});
test('dagen vervangen, nooit optellen; opgeruimde gegevens verkleinen een bewaarde dag niet; oude dagen houden hun totaal', () => {
  const h=house(),days=measure(h),once=F.mergeDays({},days,NOW),twice=F.mergeDays(once,measure(h),NOW);assert.deepEqual(twice,once);
  const purged=new Map([...h.series.net].filter(([t])=>t>=NOW-2*DAY)),less=F.mergeDays(once,measure({series:{...h.series,net:purged}}),NOW);assert.deepEqual(less['2026-02-08'],once['2026-02-08']);
  const total=view(once).yesterday.kwh,later=F.mergeDays(once,{},NOW+60*DAY);assert.ok(later['2026-02-10'].total);close(later['2026-02-10'].total.kwh,total,1e-9);assert.equal(later['2026-02-10'].bathroom,undefined);
  assert.deepEqual(Object.keys(F.mergeDays(once,{},NOW+500*DAY)),[]);
});
test('praktijk: verwarming apart als de temperatuur meestijgt, met het andere apparaat erbuiten; anders praktijk totaal', () => {
  const v=view(measure(house()));assert.equal(v.practice.separated,true);close(v.practice.w,2180,60);close(v.yesterday.practice.heatingKwh,4*1.5*2.18,0.8);assert.ok(v.yesterday.practice.kwh>v.yesterday.practice.heatingKwh+2);
  const flat=view(measure(house({practiceRises:false})));assert.equal(flat.practice.separated,false);assert.equal(flat.yesterday.practice.heatingKwh,null);assert.ok(flat.yesterday.practice.kwh>10);assert.match(flat.practice.reason,/niet|geen/);
});
test('praktijk warm bij lage instelling: melding zonder oorzaak; niet bij een normale instelling of zonder herkende verwarming', () => {
  const run=o=>{const h=house(o),d=measure(h),learned=F.learnedFrom(d,NOW,F.CFG).practice,warm=F.heatingWhileWarm({series:h.series,now:NOW,learned});return F.floorAdvice(view(d,{warm})).filter(a=>a.channel==='practice');};
  const [a]=run({practiceSet:8});assert.ok(a);assert.equal(a.tone,'watch');assert.match(a.title,/uur verwarmingsvermogen boven de ingestelde temperatuur/);assert.match(a.text,/oorzaak is niet gemeten/);assert.match(a.text,/8,0 °C/);
  assert.equal(run({practiceSet:17}).length,0);assert.equal(run({practiceSet:8,practiceRises:false}).length,0);
});
test('praktijk: een blok dat nog loopt telt al mee', () => {
  const from=NOW-DAY,p=new Map();for(let t=from;t<NOW;t+=S)p.set(t,t>=NOW-5*H?2200:40);
  const [b]=F.practiceBlocks({practice:p,temp:new Map(),from,to:NOW}).blocks;close(b.minutes,300,10);assert.equal(b.risen,null,'nog niet gebruikt om te leren');
});
// Dagtotalen zoals bewaard: verbruik daalt met de buitentemperatuur en stijgt met de instelling.
const rows=(n,f)=>Array.from({length:n},(_,i)=>{const x=f(i);return {date:`d${i}`,kwh:x.kwh,low:x.kwh*0.95,high:x.kwh*1.05,setC:x.set,outdoorC:x.out};});
test('vergelijking: alleen met dagen met dezelfde instelling en vergelijkbare buitentemperatuur', () => {
  const r=rng(5),base=i=>({set:18,out:4+2*r(),kwh:2+0.1*r()}),last=o=>[...rows(12,base),...rows(1,()=>({set:18,out:4,kwh:2,...o}))];
  assert.equal(F.compareSimilar(last({kwh:3})).status,'higher');assert.equal(F.compareSimilar(last({kwh:1.2})).status,'lower');assert.equal(F.compareSimilar(last({kwh:2.1})).status,'normal');
  assert.equal(F.compareSimilar(last({kwh:4,set:21})).status,'learning');assert.equal(F.compareSimilar(last({kwh:4,out:-8})).status,'learning');assert.equal(F.compareSimilar(last({set:null})).status,'unavailable');
});
test('effect van de instelling: alleen met genoeg dagen op verschillende instellingen, los van de buitentemperatuur', () => {
  const r=rng(9),day=i=>{const set=i%2?18:20,out=2+(i*37%10);return {set,out,kwh:2+0.35*(set-18)-0.08*(out-5)+0.1*r()};};
  const e=F.settingEffect(rows(24,day));assert.equal(e.status,'ok');close(e.perDegreeKwh,0.35,0.05);assert.deepEqual(e.settings,[18,20]);
  assert.equal(F.settingEffect(rows(24,i=>({...day(i),set:18}))).status,'learning');assert.equal(F.settingEffect(rows(8,day)).status,'learning');
  assert.equal(F.settingEffect(rows(24,i=>{const set=i%2?18:20;return {set,out:set-14,kwh:set/9+0.1*r()};})).status,'unclear','instelling en weer veranderen samen');
  assert.equal(F.settingEffect(rows(24,i=>({...day(i),kwh:2+0.8*r()}))).status,'unclear');
});
test('adviezen passen binnen de bestaande lijst: veldlengtes, schatting in de titel, geldig tot, en bestaande adviezen blijven', () => {
  const v={...view(measure(house())),comparison:{status:'higher',date:'2026-02-10',actual:3.1,usual:2,diffPct:55,daysUsed:9},effect:{status:'ok',perDegreeKwh:0.35,low:0.25,high:0.45,settings:[18,20],daysUsed:24}},raw=F.floorAdvice(v),list=adviceList({floor:raw,now:NOW});
  assert.equal(list.length,3);assert.equal(list[0].tone,'watch');
  for(const a of raw){const b=list.find(x=>x.id===a.id);for(const k of ['title','text','action','basis'])assert.equal(b[k],a[k],'niet afgekapt: '+k);assert.equal(a.channel,'bathroom');}
  assert.ok(raw.filter(a=>/kWh per dag|normaal/.test(a.title)).every(a=>/schatting/i.test(a.title+a.text)));
  assert.equal(adviceList({floor:raw,now:NOW+4*H}).length,0,'verloopt als de berekening stopt');
});

test('bandbreedte: spreiding per keer en verstoorde cycli tellen mee; nooit smaller dan de gemeten spreiding', () => {
  const kwh=[0.12,0.15,0.17,0.18,0.19,0.2,0.21,0.22,0.17,0.18],mk=bad=>({from:F.dayStart(NOW,1),complete:true,outdoorC:4,practice:{coverage:1,kwh:1,blocks:[],loose:[]},bathroom:{coverage:1,setC:18,tempC:18,cycles:kwh.map((k,i)=>i<bad?{t:i,kind:'disturbed',price:0.25}:{t:i,kind:'clean',w:800,kwh:k,low:k,high:k,minutes:14,price:0.25})}});
  const learned=F.learnCycle(mk(0).bathroom.cycles),a=F.dayView('d',mk(0),learned,{ready:false}),b=F.dayView('d',mk(4),learned,{ready:false});
  close(a.high-a.low,2*1.64*learned.sd*Math.sqrt(10),1e-9);assert.ok(a.high-a.low>0.25,'ook als elke meting op zich scherp is');assert.ok(b.high-b.low>a.high-a.low+4*(learned.high-learned.low)-1e-9);
});

test('controlescript: temperatuur uit de geschiedenis, alleen GET en toegestane leesopdrachten', () => {
  const {fromHistory}=require('../scripts/floor-heating-check.cjs'),t0=NOW-H,row=(m,v)=>({last_updated:new Date(t0+m*MIN).toISOString(),state:'unknown',attributes:{current_temperature:v}});
  const m=fromHistory([row(-60,18),row(7.5,19),row(20,null),row(30,20)],a=>a.attributes?.current_temperature,t0,NOW);
  assert.equal(m.get(t0),18);close(m.get(t0+S),18.5,1e-9);assert.equal(m.get(t0+2*S),19);assert.equal(m.has(t0+4*S),false,'onbekend blijft ontbreken');assert.equal(m.get(t0+6*S),20);
  const src=fs.readFileSync(path.join(__dirname,'../scripts/floor-heating-check.cjs'),'utf8');assert.doesNotMatch(src,/services|POST|writeFile|call_service/);
});

// ---- Lezer en Beta: alleen lezen, herstart en eigen bestand
const ENT={net:'sensor.net',solar:'sensor.zon',charger:'sensor.paal',practice:'sensor.praktijk'},IDS={...ENT,...TEMPERATURE_IDS};
function socket(series,{units={},drop=[]}={}){
  const calls=[];return {calls,async request(type,p){calls.push([type,p]);
    if(type==='recorder/list_statistic_ids')return Object.entries(IDS).filter(([k])=>!drop.includes(k)).map(([k,id])=>({statistic_id:id,statistics_unit_of_measurement:units[k]||(k in ENT?'W':'°C')}));
    if(type==='recorder/statistics_during_period'){const a=Date.parse(p.start_time),out={};for(const [k,id] of Object.entries(IDS))if(p.statistic_ids.includes(id))out[id]=[...series[k]].filter(([t])=>t>=a).map(([t,mean])=>({start:t,mean}));return out;}
    throw Error('niet toegestaan: '+type);}};
}
test('lezer: alleen de twee leesopdrachten, vaste eenheden, en een ontbrekende helper wordt genoemd', async () => {
  const h=house(),s=socket(h.series,{drop:['bathroomTemp'],units:{solar:'kWh'}}),r=await readFloorSeries({socket:s,entities:ENT,from:h.from,now:NOW});
  assert.deepEqual([...new Set(s.calls.map(c=>c[0]))],['recorder/list_statistic_ids','recorder/statistics_during_period']);assert.deepEqual(s.calls[1][1].units,{power:'W',temperature:'°C'});assert.equal(s.calls[1][1].period,'5minute');
  assert.equal(r.series.bathroomTemp,undefined);assert.equal(r.series.solar,undefined);assert.ok(r.problems.some(p=>p.includes('sensor.badkamer_vloer_temperatuur')));assert.ok(r.problems.some(p=>/eenheid kWh/.test(p)));assert.equal(r.series.net.size,h.series.net.size);
});
const beta=(dir,clock)=>new BetaPredictive({dir,config:{entities:ENT},history:{data:{hours:{},months:{}}},clock});
test('Beta: een herstart telt niets dubbel, een storing laat de dagen staan en een kapot bestand stopt de app niet', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-vloer-')),h=house({days:10}),s=socket(h.series),a=beta(dir,()=>NOW);
  await a.refreshFloor(s);assert.equal(a.floorError,null);const one=a.floorView();assert.equal(one.status,'ok');assert.equal(one.average.costEur,null,'zonder prijs geen bedrag');assert.equal(one.average.days,10);
  const b=beta(dir,()=>NOW);assert.deepEqual(b.floorView(),one,'direct na de herstart');await b.refreshFloor(s);const two=b.floorView();
  assert.equal(two.yesterday.cycles,one.yesterday.cycles);close(two.average.kwh,one.average.kwh,0.03);
  await b.refreshFloor({request:async()=>{throw Error('geen verbinding');}});assert.match(b.floorView().error,/geen verbinding/);close(b.floorView().average.kwh,two.average.kwh,1e-9);
  assert.ok(b.advice([]).advice.some(x=>x.id==='floor-bathroom-usage'&&/Kosten onbekend/.test(x.text)));assert.ok(b.payload().floorHeating.yesterday);
  fs.writeFileSync(path.join(dir,'beta-floor-heating.json'),'{kapot');assert.equal(beta(dir,()=>NOW).floorView().status,'learning');
});
test('Beta: de prijs van het juiste kwartier telt, ook in de Zonneplan-schaal', async () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-vloer-')),h=house(),b=beta(dir,()=>NOW);
  for(let t=h.from-h.from%H;t<NOW;t+=H)b.history.data.hours[new Date(t).toISOString()]={price:[0.2,2000000,0.2,0.2]};
  await b.refreshFloor(socket(h.series));const y=b.floorView().yesterday;close(y.costEur,y.kwh*0.2,1e-6);
});
