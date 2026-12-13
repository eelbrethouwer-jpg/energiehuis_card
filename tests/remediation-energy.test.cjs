'use strict';
const {versionOf}=require('../agent/core/approvals.cjs');
const current=(store,id)=>({version:versionOf(store.data.decisions.find(d=>d.id===id))});
// Regressietests ENERGY-01, 02, 03, 04, 09 en 10 (review 13-12-2026).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {JsonStore,HomeAssistantReader,validateConfig,analyze}=require('../agent/lib.cjs');
const {History}=require('../agent/energy/history.cjs');
const {backfill}=require('../agent/energy/backfill.cjs');
const {planSessions}=require('../agent/energy/charging.cjs');
const {compareCharging}=require('../agent/planning.cjs');
const {createStatusServer,statusPayload}=require('../agent/status-server.cjs');

const HOUR=3600000,QUARTER=900000,DAY=86400000;
const NOW=Date.parse('2026-12-13T10:00:00Z');
const iso=t=>new Date(t).toISOString();
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'rem-energy-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true});
const close=(a,b,msg)=>assert.ok(Math.abs(a-b)<1e-6,`${msg||''} ${a} != ${b}`);
const settings={enabled:true,maxChargeKw:7.2,departureTime:'18:00',sessionKwh:[30],efficiency:0.9,exportValueEurKwh:null};
const priceEntity=({state='0.25',at=NOW,hours=12,stamp=true}={})=>({state,...(stamp?{last_updated:iso(at),last_reported:iso(at)}:{}),
  attributes:{unit_of_measurement:'€/kWh',forecast:Array.from({length:hours},(_,i)=>({start:iso(NOW+i*HOUR),price:0.2+i/100}))}});
const plan=entity=>planSessions({priceEntity:entity,settings,now:NOW});

test('ENERGY-01 an unavailable or unknown price sensor gives no charging advice despite old forecast attributes',()=>{
  for(const state of ['unavailable','unknown','','none']){
    const result=plan(priceEntity({state}));
    assert.equal(result.status,'uncertain_prices',state);assert.equal(result.sessions,undefined);
  }
});
test('ENERGY-01 missing, old or future price timestamps give no advice; an hourly tariff stays valid longer',()=>{
  assert.equal(plan(priceEntity({stamp:false})).status,'uncertain_prices');
  assert.equal(plan(priceEntity({at:NOW-5*HOUR})).status,'uncertain_prices');
  assert.equal(plan(priceEntity({at:NOW+HOUR})).status,'uncertain_prices');
  assert.equal(plan(priceEntity({at:NOW-90*60000})).status,'ready');
  const ready=plan(priceEntity());
  assert.equal(ready.status,'ready');assert.equal(ready.priceSource.lastSeen,iso(NOW));
});

const sample=(at,values)=>({at:iso(at),powerW:{},costs:{},readings:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,{quality:'measured',value:v,measuredAt:iso(at)}]))});
const dayValue=(history,field)=>Object.values(history.data.days).at(-1)[field];
test('ENERGY-02 the last valid cost wins: falling and negative day costs are kept',()=>{
  const history=new History(null);
  [3,4,2,1,1.5].forEach((v,i)=>history.record(sample(NOW+i*QUARTER,{electricityCostToday:v})));
  assert.equal(dayValue(history,'electricityCostToday'),1.5);
  [-0.5,-1.2].forEach((v,i)=>history.record(sample(NOW+(6+i)*QUARTER,{electricityCostToday:v})));
  assert.equal(dayValue(history,'electricityCostToday'),-1.2);
  history.record(sample(NOW+8*QUARTER,{electricityCostToday:0}));
  assert.equal(dayValue(history,'electricityCostToday'),0);
});
test('ENERGY-02 an older measurement never overwrites a newer one and belongs to its own day',()=>{
  const history=new History(null),midnight=Date.parse('2026-12-13T23:00:00Z');
  history.record(sample(midnight-QUARTER,{electricityCostToday:2,gasToday:3}));
  history.record(sample(midnight-2*QUARTER,{electricityCostToday:9,gasToday:1}));
  assert.equal(history.data.days['2026-12-13'].electricityCostToday,2);
  // Analyse na middernacht met een meting van vóór middernacht: die hoort bij de oude dag.
  const late={...sample(midnight-60000,{electricityCostToday:2.5}),at:iso(midnight+60000)};
  history.record(late);
  assert.equal(history.data.days['2026-12-13'].electricityCostToday,2.5);
  assert.equal(history.data.days['2026-12-14'],undefined);
  assert.equal(history.completeDays('electricityCostToday',midnight+DAY,5).at(-1).value,2.5);
});
test('ENERGY-02 physical counters reject negative values and mid-day drops, but accept a late midnight reset',()=>{
  const history=new History(null),start=Date.parse('2026-12-12T23:00:00Z');
  history.record(sample(start+60000,{gasToday:12}));
  history.record(sample(start+QUARTER,{gasToday:0}));
  assert.equal(dayValue(history,'gasToday'),0,'late reset after midnight');
  history.record(sample(start+10*HOUR,{gasToday:4}));
  history.record(sample(start+11*HOUR,{gasToday:-1}));
  history.record(sample(start+12*HOUR,{gasToday:0}));
  assert.equal(dayValue(history,'gasToday'),4);
});
test('ENERGY-02 existing day values are not rewritten on load',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'h.json');
    const raw={schema:1,hours:{},days:{'2026-12-01':{electricityCostToday:4,electricityCostTodayHour:23}},months:{},backfilledAt:null};
    fs.writeFileSync(file,JSON.stringify(raw));
    assert.deepEqual(new History(file).data.days,raw.days);
  }finally{clean(dir);}
});

const series=(id,points)=>points.map(([t,state],i)=>i?{state,last_changed:iso(t)}:{entity_id:id,state,last_changed:iso(t)});
async function load(rowsById,entities,{days=1,now=NOW,prefill=null}={}){
  const history=new History(null);prefill?.(history);
  const states=Object.fromEntries(Object.values(entities).map(id=>[id,{attributes:{unit_of_measurement:'W'}}]));
  const reader={history:async(ids,from,to)=>ids.map(id=>(rowsById[id]||[]).filter(([t])=>t>=from&&t<to)).map((points,i)=>series(ids[i],points)).filter(r=>r.length)};
  await backfill({reader,history,config:{entities,sensorMaxAgeMinutes:30},states,finite:v=>Number.isFinite(Number(v))&&v!==''?Number(v):null,now,days});
  return history;
}
const filled=(history,channel)=>Object.values(history.data.hours).flatMap(h=>h[channel]||[]).filter(v=>v!==null).length;
test('ENERGY-03 one power measurement followed by twelve silent hours is not twelve hours of consumption',async()=>{
  const history=await load({'sensor.net':[[NOW-12*HOUR,'2000']]},{net:'sensor.net'});
  assert.ok(filled(history,'net')<=3,'quarters filled: '+filled(history,'net'));
});
test('ENERGY-03 a constant value is kept while the recorder is demonstrably alive, and unknown ends it',async()=>{
  const alive=Array.from({length:48},(_,i)=>[NOW-12*HOUR+i*QUARTER+1000,String(100+i)]);
  const history=await load({'sensor.net':alive,'sensor.solar':[[NOW-12*HOUR,'0'],[NOW-2*HOUR,'unavailable']]},{net:'sensor.net',solar:'sensor.solar'});
  const count=filled(history,'solar');
  assert.ok(count>=38&&count<=40,'held constant for 10 hours, then unknown: '+count);
  assert.ok(Object.values(history.data.hours).some(h=>h.origin?.solar?.includes('recorder_held')),'origin not recorded');
});
test('ENERGY-03 a gap in all series stays unknown and live measurements are never overwritten',async()=>{
  const rows=[[NOW-10*HOUR,'500'],[NOW-10*HOUR+QUARTER,'510'],[NOW-2*HOUR,'520']];
  const history=await load({'sensor.net':rows,'sensor.house':rows},{net:'sensor.net',house:'sensor.house'},{prefill:h=>h.setQuarter('net',NOW-10*HOUR,999)});
  assert.equal(history.data.hours[iso(NOW-10*HOUR)].net[0],999);
  const middle=history.data.hours[iso(NOW-6*HOUR)];
  assert.ok(!middle||(middle.net||[]).every(v=>v===null),'gap was filled');
});
test('ENERGY-03 a value is not carried across day chunks without data',async()=>{
  const history=await load({'sensor.net':[[NOW-3*DAY+HOUR,'800']]},{net:'sensor.net'},{days:3});
  assert.ok(filled(history,'net')<=3,String(filled(history,'net')));
});

const slot=(h,price,solarKw=0,availableKw=7.2,minutes=60)=>({start:iso(NOW+h*HOUR),durationMinutes:minutes,priceEurKwh:price,solarKw,availableKw});
const charge=(slots,neededKwh,extra={})=>compareCharging({now:iso(NOW),departAt:iso(NOW+12*HOUR),neededKwh,maxChargeKw:7.2,efficiency:0.9,exportOpportunityEurKwh:0.05,slots,...extra});
test('ENERGY-04 a partial slot reports its real charging time and only the solar of that time',()=>{
  const result=charge([slot(0,0.30,5)],1.8).strategies.combined;
  const entry=result.schedule[0];
  close(entry.chargeMinutes,2/7.2*60,'minutes');
  close(entry.solarKwh,5*2/7.2,'solar');
  close(entry.gridKwh,2-5*2/7.2,'grid');
  close(result.costEur,entry.gridKwh*0.30+entry.solarKwh*0.05,'cost');
});
test('ENERGY-04 energy is conserved across grid, solar, losses and battery for 30 and 40 kWh',()=>{
  const slots=[0,1,2,3,4,5,6].map(h=>slot(h,[0.3,-0.05,0.2,0.1,0.25,0.15,0.4][h],h===2?6:0));
  for(const kwh of [30,40]){
    const result=charge(slots,kwh).strategies.combined;
    assert.equal(result.feasible,true);
    close(result.gridKwh+result.solarKwh,kwh/0.9,'input');
    close(result.schedule.reduce((s,x)=>s+x.deliveredKwh,0),kwh,'delivered');
    close(result.schedule.reduce((s,x)=>s+x.chargeMinutes,0)/60*7.2,kwh/0.9,'time');
  }
  assert.equal(charge(slots,60).chosen,null);
});
test('ENERGY-04 quarter slots and a block ending in a partial slot give consistent times',()=>{
  const quarters=Array.from({length:8},(_,i)=>({...slot(0,0.1,0,7.2,15),start:iso(NOW+i*QUARTER)}));
  const result=charge(quarters,3).strategies.cheapest;
  close(result.schedule.reduce((s,x)=>s+x.chargeMinutes,0),3/0.9/7.2*60);
  const entity=priceEntity();
  const session=planSessions({priceEntity:entity,settings:{...settings,sessionKwh:[1.8]},now:NOW}).sessions[0];
  const block=session.blocks[0];
  close((Date.parse(block.end)-Date.parse(block.start))/60000,2/7.2*60,'block length');
  close(session.chargeHours,2/7.2);
});
test('ENERGY-04 the greedy choice matches an exhaustive search for small cases',()=>{
  const slots=[slot(0,0.30,0,4),slot(1,0.10,0,4),slot(2,0.35,4,4),slot(3,-0.02,1,4)];
  const need=7;
  const best=charge(slots,need,{maxChargeKw:4});
  const chosen=best.strategies[best.chosen].costEur;
  let exhaustive=Infinity;
  const steps=Array.from({length:41},(_,i)=>i/40),cap=3.6;
  for(const a of steps)for(const b of steps)for(const c of steps){
    const d=(need-(a+b+c)*cap)/cap;if(d<-1e-9||d>1+1e-9)continue;
    const cost=[a,b,c,d].reduce((sum,f,i)=>{const s=slots[i],input=4*f,solar=s.solarKw*f;return sum+(input-solar)*s.priceEurKwh+solar*0.05;},0);
    exhaustive=Math.min(exhaustive,cost);
  }
  assert.ok(chosen<=exhaustive+1e-9,`greedy ${chosen} worse than ${exhaustive}`);
});

const proposal=(id,cost)=>({id,slotKey:'plan-x',kind:'charge_plan',expectedCostEur:cost,createdAt:iso(NOW),expiresAt:iso(NOW+10*DAY),title:id,blocks:[]});
function replaced(dir){
  const store=new JsonStore(path.join(dir,'s.json'));store.load();
  store.addDecisionOnce(proposal('old',3));store.addDecisionOnce(proposal('new',2));
  return store;
}
test('ENERGY-09 a replaced, expired or changed proposal cannot be approved',()=>{
  const dir=temp();
  try{
    const store=replaced(dir);
    assert.throws(()=>store.review('old','approved',NOW,current(store,'old')),/superseded/i);
    assert.throws(()=>store.review('new','approved',NOW+11*DAY,current(store,'new')),/expired/i);
    assert.throws(()=>store.review('new','approved',NOW,{version:'0000000000000000'}),/changed/i);
    const listed=statusPayload(store,NOW).advice;
    assert.equal(listed.length,1);
    assert.equal(store.review('new','approved',NOW,{version:listed[0].version}).version,listed[0].version);
  }finally{clean(dir);}
});
test('ENERGY-09 a stale browser screen gets a clear refusal and the current version is accepted',async()=>{
  const dir=temp();
  try{
    const store=new JsonStore(path.join(dir,'s.json'));store.load();
    const future=c=>({...c,expiresAt:iso(Date.now()+3600000)});
    store.addDecisionOnce(future(proposal('old',3)));
    const server=createStatusServer(store,'http://homeassistant:8123',0,{approvals:true,localPage:true});
    await new Promise(resolve=>server.once('listening',resolve));
    try{
      const base=`http://127.0.0.1:${server.address().port}`;
      const get=async()=>(await (await fetch(base+'/status')).json()).advice;
      const post=body=>fetch(base+'/approvals',{method:'POST',headers:{'content-type':'application/json','x-energy-agent':'review'},body:JSON.stringify(body)});
      const screen=(await get())[0];
      store.addDecisionOnce(future(proposal('new',2)));
      const stale=await post({id:screen.id,choice:'approved',version:screen.version});
      assert.equal(stale.status,409);assert.match((await stale.json()).error,/superseded/i);
      assert.equal((await post({id:'new',choice:'approved'})).status,409,'a version is required from the browser');
      const current=(await get())[0];
      assert.equal((await post({id:current.id,choice:'approved',version:current.version})).status,200);
      assert.equal(store.data.approvals.length,1);
    }finally{server.close();}
  }finally{clean(dir);}
});

const config=url=>({homeAssistantUrl:url,entities:{}});
test('ENERGY-10 only safe Home Assistant addresses are accepted',()=>{
  for(const url of ['http://homeassistant:8123','http://supervisor/core','http://192.168.1.10:8123','http://127.0.0.1:8123','http://ha.local:8123','https://ha.example.com'])assert.doesNotThrow(()=>validateConfig(config(url)),url);
  for(const url of ['http://ha.example.com','http://8.8.8.8:8123','https://user:pass@ha.example.com','http://homeassistant:8123/?x=1','ftp://homeassistant','http://[2001:db8::1]:8123'])assert.throws(()=>validateConfig(config(url)),undefined,url);
  assert.doesNotThrow(()=>validateConfig({...config('http://nas.example.internal'),allowInsecureHosts:['nas.example.internal']}));
});
test('ENERGY-10 the token is never sent to a redirect target and only GET is used',async()=>{
  const seen=[];
  const target=http.createServer((req,res)=>{seen.push({auth:req.headers.authorization,method:req.method});res.end('[]');});
  await new Promise(r=>target.listen(0,'127.0.0.1',r));
  const redirect=http.createServer((req,res)=>{res.writeHead(302,{location:`http://127.0.0.1:${target.address().port}/api/states`});res.end();});
  await new Promise(r=>redirect.listen(0,'127.0.0.1',r));
  try{
    const reader=new HomeAssistantReader(`http://127.0.0.1:${redirect.address().port}`,'fictief-token-123',fetch,{retryDelayMs:1});
    await assert.rejects(reader.states(),error=>!error.message.includes('fictief-token'));
    await assert.rejects(reader.history(['sensor.a'],NOW-HOUR,NOW));
    assert.deepEqual(seen,[]);
  }finally{target.close();redirect.close();}
});
test('ENERGY-10 a malformed token or a chatty server error never puts the token in a message',async()=>{
  const token='fictief-geheim-456';
  const failing=async()=>{throw Error(`request with Bearer ${token} failed`);};
  await assert.rejects(new HomeAssistantReader('http://127.0.0.1:1',token,failing,{retryDelayMs:1}).states(),e=>!e.message.includes(token));
  const garbage=async()=>({ok:true,json:async()=>JSON.parse(token)});
  await assert.rejects(new HomeAssistantReader('http://127.0.0.1:1',token,garbage,{retryDelayMs:1}).states(),e=>!e.message.includes(token.slice(0,8)));
  let message='';
  try{await new HomeAssistantReader('http://127.0.0.1:1',token+'\nx',fetch,{retryDelayMs:1}).states();}catch(e){message=e.message;}
  assert.ok(message,'a token with a newline must be refused');assert.ok(!message.includes(token),message);
});
test('ENERGY-10 cross-site browser requests are refused and approvals stay off by default',async()=>{
  const store={data:{agent:{},decisions:[],observations:[],approvals:[]},review:()=>({id:'x',choice:'approved'})};
  for(const ingressPage of [false,true]){
    const server=createStatusServer(store,'http://homeassistant:8123',0,{approvals:true,ingressPage});
    await new Promise(r=>server.once('listening',r));
    try{
      const res=await fetch(`http://127.0.0.1:${server.address().port}/approvals`,{method:'POST',headers:{'content-type':'application/json','x-energy-agent':'review','sec-fetch-site':'cross-site'},body:'{}'});
      assert.equal(res.status,403,'ingress='+ingressPage);
    }finally{server.close();}
  }
  assert.equal(validateConfig(config('http://homeassistant:8123')).approvalsUi,false);
});
test('ENERGY-10 the packaged app writes no token to disk',()=>{
  const start=fs.readFileSync(path.join(__dirname,'..','energy_agent_app','start.cjs'),'utf8');
  const config=start.slice(start.indexOf('validateConfig({'),start.indexOf('writeFileSync'));
  assert.doesNotMatch(config,/ha_token/);
  assert.equal(analyze({},validateConfig({homeAssistantUrl:'http://homeassistant:8123',entities:{}}),NOW).readings.token,undefined);
});
