'use strict';
const {versionOf}=require('../agent/core/approvals.cjs');
const current=(store,id)=>({version:versionOf(store.data.decisions.find(d=>d.id===id))});
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {finite,validateConfig,reading,analyze,JsonStore,acquireLock,HomeAssistantReader,EnergyAgent}=require('../agent/lib.cjs');
const time=Date.parse('2026-12-12T10:00:00Z');
const entities={net:'sensor.net',solar:'sensor.solar',charger:'sensor.charger',price:'sensor.price',house:'sensor.house',practice:'sensor.practice',gasCostMonth:'sensor.gas_cost',electricityCostMonth:'sensor.electricity_cost'};
const config=validateConfig({homeAssistantUrl:'http://ha.local:8123',entities});
const sensor=(state,unit='W',at=time)=>({state:String(state),attributes:{unit_of_measurement:unit},last_updated:new Date(at).toISOString()});
const states=()=>({[entities.net]:sensor(3000),[entities.solar]:sensor(2000),[entities.charger]:sensor(1000),[entities.price]:sensor(0.42,'€/kWh'),[entities.house]:sensor(2500),[entities.practice]:sensor(500),[entities.gasCostMonth]:sensor(60,'€'),[entities.electricityCostMonth]:sensor(95,'€')});
test('unknown, unavailable, stale and invalid sensor values never become zero',()=>{
  for(const x of [null,undefined,'','unknown','unavailable','none',true,'NaN'])assert.equal(finite(x),null);
  assert.equal(reading({a:sensor('unavailable')},'a',time,60000).value,null);
  assert.equal(reading({a:sensor(0,'W',time-120000)},'a',time,60000).quality,'stale');
  assert.equal(reading({},'a',time,60000).quality,'missing');
  assert.equal(reading({},'',time,60000).quality,'not_configured');
});
test('separated power, observations and complete costs use fresh measurements',()=>{
  const result=analyze(states(),config,time);
  assert.equal(result.powerW.house,3500);
  assert.equal(result.powerW.houseTemplate,2500);
  assert.equal(result.costs.knownMonthly,155);
  assert.equal(result.costs.complete,true);
  assert.equal(result.observations.find(x=>x.kind==='expensive_import').watts,3000);
});
test('missing practice and stale charger prevent invented house and solar advice',()=>{
  const s=states();delete s[entities.practice];s[entities.net]=sensor(-1400);s[entities.charger]=sensor(0,'W',time-3600000);
  const result=analyze(s,config,time);
  assert.equal(result.powerW.house,null);
  assert.equal(result.powerW.charger,null);
  assert.equal(result.observations.some(x=>x.kind==='unused_solar'),false);
  assert.equal(result.observations.some(x=>x.kind==='data_quality'&&x.source==='charger'),true);
});
test('read-only HTTP adapter issues only GET and rejects failure',async()=>{
  let options;
  const reader=new HomeAssistantReader('http://ha.local/','secret',async(_,o)=>{options=o;return {ok:true,json:async()=>[{entity_id:'sensor.net',state:'1'}]};});
  assert.equal((await reader.states())['sensor.net'].state,'1');
  assert.equal(options.method,'GET');
  assert.equal(options.headers.Authorization,'Bearer secret');
  await assert.rejects(new HomeAssistantReader('http://ha','',async()=>{}).states(),/HA_TOKEN/);
  await assert.rejects(new HomeAssistantReader('http://ha','x',async()=>({ok:false,status:503})).states(),/503/);
});
test('brief Home Assistant timeout retries GET once; unauthorized does not retry',async()=>{
  let calls=0;
  const reader=new HomeAssistantReader('http://ha','token',async()=>{calls++;if(calls===1)throw Object.assign(Error('timeout'),{name:'TimeoutError'});return {ok:true,json:async()=>[{entity_id:'sensor.net',state:'5'}]};},{retryDelayMs:0});
  assert.equal((await reader.states())['sensor.net'].state,'5');
  assert.equal(calls,2);
  calls=0;
  await assert.rejects(new HomeAssistantReader('http://ha','token',async()=>{calls++;return {ok:false,status:401};},{retryDelayMs:0}).states(),/401/);
  assert.equal(calls,1);
});
test('repeated event polling failures are logged at most once per five minutes',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'energy-agent-'));
  try{
    let now=time;const errors=[];const store=new JsonStore(path.join(dir,'state.json'));store.load();
    const agent=new EnergyAgent({config,reader:{states:async()=>{throw Error('offline');}},store,clock:()=>now,logger:{error(...parts){errors.push(parts.join(' '));}}});
    await agent.checkEvents();now+=60000;await agent.checkEvents();assert.equal(errors.length,1);
    now+=300000;await agent.checkEvents();assert.equal(errors.length,2);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('store persists, rejects expired and double approvals',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'energy-agent-'));
  try{
    const file=path.join(dir,'state.json'),store=new JsonStore(file);store.load();
    store.addDecision({id:'one',expiresAt:new Date(time+1000).toISOString()});
    assert.throws(()=>store.review('one','approved',time+1001,current(store,'one')),/expired/);
    assert.equal(store.review('one','approved',time,current(store,'one')).choice,'approved');
    // CORE-01: dezelfde keuze nogmaals is idempotent; de tegenovergestelde keuze wordt geweigerd.
    assert.equal(store.review('one','approved',time+1,current(store,'one')).at,new Date(time).toISOString());
    assert.throws(()=>store.review('one','rejected',time,current(store,'one')),/Already/);
    assert.equal(new JsonStore(file).load().approvals.length,1);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('duplicate run is coalesced, restart retains memory, HA outage recovers',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'energy-agent-'));
  try{
    const file=path.join(dir,'state.json'),store=new JsonStore(file);store.load();
    let calls=0,fail=false;
    const reader={states:async()=>{calls++;await new Promise(r=>setTimeout(r,5));if(fail)throw Error('offline');return states();}};
    const agent=new EnergyAgent({config,reader,store,clock:()=>time,logger:{error(){}}});
    await Promise.all([agent.run(),agent.run()]);assert.equal(calls,1);
    assert.equal(store.data.agent.status,'active');
    assert.equal(new JsonStore(file).load().agent.lastAnalysis,new Date(time).toISOString());
    fail=true;await assert.rejects(agent.run(),/offline/);assert.equal(store.data.agent.status,'error');
    fail=false;await agent.run();assert.equal(store.data.agent.status,'active');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('event polling runs only when a watched sensor changes',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'energy-agent-'));
  try{
    let sample=states(),calls=0;const store=new JsonStore(path.join(dir,'state.json'));store.load();
    const agent=new EnergyAgent({config,reader:{states:async()=>{calls++;return sample;}},store,clock:()=>time,logger:{error(){}}});
    assert.equal(await agent.checkEvents(),null);assert.equal(await agent.checkEvents(),null);
    sample={...sample,[entities.net]:sensor(3200)};
    assert.equal((await agent.checkEvents()).powerW.net,3200);assert.equal(calls,3);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('actuation and external AI flags are refused at configuration boundary',()=>{
  assert.throws(()=>validateConfig({...config,features:{deviceControl:true}}),/Device control/);
  assert.throws(()=>validateConfig({...config,features:{ai:true}}),/AI providers/);
});
test('second process is refused and stale lock can recover',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'energy-agent-'));
  try{
    const file=path.join(dir,'state.json'),release=acquireLock(file);
    assert.throws(()=>acquireLock(file),/already running/);
    release();fs.writeFileSync(file+'.lock','99999999');
    const recovered=acquireLock(file);recovered();
    assert.equal(fs.existsSync(file+'.lock'),false);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('background process analyzes through mock HA while dashboard is closed',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'energy-agent-'));
  const methods=[];
  const server=http.createServer((req,res)=>{
    methods.push(req.method+' '+req.url);
    res.setHeader('content-type','application/json');
    res.end(JSON.stringify(Object.entries(states()).map(([entity_id,value])=>({entity_id,...value,last_updated:new Date().toISOString()}))));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const file=path.join(dir,'config.json'),stateFile=path.join(dir,'state.json');
  fs.writeFileSync(file,JSON.stringify({...config,homeAssistantUrl:`http://127.0.0.1:${server.address().port}`,stateFile}));
  const child=spawn(process.execPath,[path.join(__dirname,'../agent/run.cjs'),'start',file],{env:{...process.env,HA_TOKEN:'mock-token'},stdio:['ignore','pipe','pipe']});
  let diagnostics='';child.stdout.on('data',x=>diagnostics+=x);child.stderr.on('data',x=>diagnostics+=x);
  try{
    let data=null;
    for(let i=0;i<600;i++){
      await new Promise(r=>setTimeout(r,50));
      try{data=JSON.parse(fs.readFileSync(stateFile,'utf8'));}catch(_){}
      if(data?.agent.status==='active')break;
      if(child.exitCode!==null)break;
    }
    assert.equal(data?.agent.status,'active',diagnostics);
    assert.equal(data.latest.powerW.house,3500);
    assert.equal(child.exitCode,null);
    assert.deepEqual(methods,['GET /api/states']);
  }finally{
    child.kill();await new Promise(resolve=>child.once('exit',resolve));
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
