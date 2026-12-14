'use strict';
const {versionOf}=require('../agent/core/approvals.cjs');
const current=(store,id)=>({version:versionOf(store.data.decisions.find(d=>d.id===id))});
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {writeJsonAtomic,readJson}=require('../agent/core/store.cjs');
const {decide,ToolRegistry,AGENTS,BLOCKED}=require('../agent/core/policy.cjs');
const {AuditLog}=require('../agent/core/audit.cjs');
const {reviewState}=require('../agent/core/approvals.cjs');
const {Scheduler}=require('../agent/core/scheduler.cjs');
const {summarize,CostGuard}=require('../agent/core/ai-provider.cjs');
const {health}=require('../agent/core/health.cjs');
const {JsonStore,EnergyAgent,validateConfig}=require('../agent/lib.cjs');
const {createStatusServer}=require('../agent/status-server.cjs');

const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'agent-core-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true});
const time=Date.parse('2026-12-12T10:00:00Z');

test('atomic write retries a Windows rename refusal and cleans up when it keeps failing',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'s.json');let calls=0;
    writeJsonAtomic(file,{a:1},{rename:(from,to)=>{if(++calls<3)throw Object.assign(Error('busy'),{code:'EPERM'});fs.renameSync(from,to);}});
    assert.equal(calls,3);assert.deepEqual(readJson(file,null),{a:1});
    assert.throws(()=>writeJsonAtomic(file,{a:2},{attempts:2,rename:()=>{throw Object.assign(Error('busy'),{code:'EBUSY'});}}),/busy/);
    assert.deepEqual(readJson(file,null),{a:1});
    assert.deepEqual(fs.readdirSync(dir),['s.json']);
  }finally{clean(dir);}
});
test('corrupt state is set aside, not overwritten, and the agent memory restarts',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json');fs.writeFileSync(file,'{"schema":1,');
    assert.throws(()=>new JsonStore(file).load(),SyntaxError);
    const data=new JsonStore(file).loadOrRecover(()=>123);
    assert.equal(data.schema,1);assert.ok(data.agent.recoveredFromCorruptStateAt);
    assert.equal(fs.readFileSync(file+'.corrupt-123','utf8'),'{"schema":1,');
  }finally{clean(dir);}
});
test('a review from another process survives a later save by the running agent',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json');
    const running=new JsonStore(file);running.load();running.addDecision({id:'x'});
    const cli=new JsonStore(file);cli.load();cli.review('x','approved',time,current(cli,'x'));
    running.save();
    assert.equal(new JsonStore(file).load().approvals.length,1);
    assert.throws(()=>running.review('x','rejected',time,current(cli,'x')),/Already reviewed/);
  }finally{clean(dir);}
});
test('no agent at any autonomy level can touch devices, Home Assistant writes, paid AI or data export',()=>{
  for(const agent of Object.keys(AGENTS))for(const effect of BLOCKED)assert.equal(decide(agent,effect).allowed,false);
  assert.equal(decide('energy','read').allowed,true);
  assert.equal(decide('stranger','read').allowed,false);
  assert.equal(decide('constructor','read').allowed,false);
  assert.throws(()=>{AGENTS.energy.level=9;},TypeError);
  assert.throws(()=>{BLOCKED.length=0;},TypeError);
});
test('denied tool calls do not run and are audited; tools cannot be replaced',()=>{
  const dir=temp();
  try{
    const audit=new AuditLog(path.join(dir,'a.jsonl'));const tools=new ToolRegistry({agentId:'energy',audit});
    let ran=false;
    tools.register('charger.start',{effect:'physical',run:()=>{ran=true;}});
    assert.throws(()=>tools.invoke('charger.start'),/blocked_effect/);
    assert.throws(()=>tools.invoke('nope'),/unknown_tool/);
    assert.throws(()=>tools.register('charger.start',{effect:'read',run(){}}),/already registered/);
    assert.equal(ran,false);
    assert.equal(audit.tail().filter(x=>x.type==='tool_denied').length,2);
  }finally{clean(dir);}
});
test('audit chain continues after restart and reveals edits',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'a.jsonl');
    new AuditLog(file).append({type:'one'});new AuditLog(file).append({type:'two'});
    assert.deepEqual(new AuditLog(file).verify(),{ok:true,records:2});
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('"one"','"edited"'));
    assert.equal(new AuditLog(file).verify().ok,false);
  }finally{clean(dir);}
});
test('review state distinguishes open, later, final and expired',()=>{
  const d={id:'a',expiresAt:new Date(time+1000).toISOString()};
  assert.equal(reviewState(d,[],time),'open');
  assert.equal(reviewState(d,[{id:'a',choice:'later'}],time),'later');
  // ENERGY-09: na verlopen is de actuele stand 'expired'; de oude keuze blijft apart zichtbaar.
  assert.equal(reviewState(d,[{id:'a',choice:'rejected'}],time+5000),'expired');
  assert.equal(reviewState(d,[],time+5000),'expired');
});
test('scheduler never overlaps a job and backs off after failures',async()=>{
  const delays=[];let release,runs=0,fail=true;
  const scheduler=new Scheduler({logger:{error(){}},setTimer:(fn,ms)=>{delays.push(ms);return 1;},clearTimer(){}});
  const job=scheduler.every('a',900000,()=>{runs++;return new Promise((ok,no)=>{release=()=>fail?no(Error('x')):ok();});},{retryMs:60000});
  const first=scheduler.trigger('a'),second=scheduler.trigger('a');
  assert.equal(first,second);assert.equal(runs,1);release();await first;
  assert.equal(scheduler.delayFor(job),60000);
  job.failures=10;assert.equal(scheduler.delayFor(job),900000);
  fail=false;const third=scheduler.trigger('a');release();await third;
  assert.equal(scheduler.delayFor(job),900000);assert.equal(job.failures,0);
  scheduler.stop();
});
test('AI provider failure, timeout or cost never blocks the agent',async()=>{
  assert.equal((await summarize('none',['a'])).status,'disabled');
  assert.equal((await summarize('mock',['a'])).status,'ok');
  assert.equal((await summarize('openai',['a'])).status,'unknown_provider');
  const broken={x:{costPerCallEur:0,summarize:async()=>{throw Error('down');}}};
  assert.equal((await summarize('x',[],{providers:broken})).status,'failed');
  const slow={x:{costPerCallEur:0,summarize:()=>new Promise(()=>{})}};
  assert.match((await summarize('x',[],{providers:slow,timeoutMs:10})).reason,/timeout/);
  let called=false;
  const paid={x:{costPerCallEur:0.01,summarize:async()=>{called=true;return 'y';}}};
  assert.match((await summarize('x',[],{providers:paid,guard:new CostGuard()})).reason,/budget/);
  assert.equal(called,false);
  assert.throws(()=>validateConfig({homeAssistantUrl:'http://ha',entities:{},aiProvider:'openai'}),/local AI providers/);
});
test('health reports offline, failing and healthy from the heartbeat',()=>{
  const beat=new Date(time).toISOString();
  assert.equal(health({status:'active',heartbeat:beat},{now:time}).state,'healthy');
  assert.equal(health({status:'error',heartbeat:beat,consecutiveFailures:3},{now:time}).state,'failing');
  assert.equal(health({status:'active',heartbeat:beat},{now:time+600000}).state,'offline');
  assert.equal(health({},{now:time}).state,'offline');
});
test('a failing state write is reported as an error instead of being lost silently',async()=>{
  const dir=temp();
  try{
    const store=new JsonStore(path.join(dir,'s.json'));store.load();
    const save=store.save.bind(store);let failOnce=true;
    store.save=()=>{if(failOnce){failOnce=false;throw Error('disk busy');}save();};
    const agent=new EnergyAgent({config:validateConfig({homeAssistantUrl:'http://ha',entities:{}}),reader:{states:async()=>({})},store,logger:{error(){}}});
    await assert.rejects(agent.run(),/disk busy/);
    assert.equal(store.data.agent.status,'error');assert.equal(store.data.agent.consecutiveFailures,1);
    await agent.run();assert.equal(store.data.agent.status,'active');assert.equal(store.data.agent.consecutiveFailures,0);
  }finally{clean(dir);}
});

async function serve(options){
  const dir=temp(),store=new JsonStore(path.join(dir,'s.json'));store.load();
  store.addDecision({id:'p1',title:'t',expiresAt:new Date(Date.now()+3600000).toISOString()});
  const server=createStatusServer(store,'http://homeassistant.local:8123',0,options);
  await new Promise(resolve=>server.once('listening',resolve));
  return {store,base:`http://127.0.0.1:${server.address().port}`,close:async()=>{await new Promise(resolve=>server.close(resolve));clean(dir);}};
}
const post=async(base,headers,body={id:'p1',choice:'approved'})=>{
  if(typeof body!=='string'){const current=(await (await fetch(base+'/status')).json()).advice.find(x=>x.id===body.id);body={...body,version:current?.version??'onbekend'};}
  return fetch(base+'/approvals',{method:'POST',headers,body:typeof body==='string'?body:JSON.stringify(body)});
};
const good={'content-type':'application/json','x-energy-agent':'review'};

test('loopback status refuses a foreign Host header',async()=>{
  const s=await serve({});
  try{
    const http=require('node:http');
    const code=await new Promise((resolve,reject)=>http.get(s.base+'/status',{headers:{host:'evil.example'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject));
    assert.equal(code,403);
  }finally{await s.close();}
});
test('approval endpoint is off by default',async()=>{
  const s=await serve({});
  try{assert.equal((await post(s.base,good)).status,404);assert.equal(s.store.data.approvals.length,0);}
  finally{await s.close();}
});
test('enabled approval endpoint rejects cross-site shapes and duplicates, and only records',async()=>{
  const s=await serve({approvals:true});
  try{
    assert.equal((await post(s.base,{'content-type':'text/plain','x-energy-agent':'review'})).status,403);
    assert.equal((await post(s.base,{'content-type':'application/json'})).status,403);
    assert.equal((await post(s.base,{...good,origin:'http://evil.example'})).status,403);
    assert.equal((await fetch(s.base+'/approvals',{method:'OPTIONS',headers:{origin:'http://evil.example'}})).status,403);
    assert.equal((await post(s.base,good,'{oops')).status,409);
    assert.equal(s.store.data.approvals.length,0);
    assert.equal((await post(s.base,good)).status,200);
    // CORE-01: herhalen is idempotent (geen tweede record); omkeren wordt geweigerd.
    assert.equal((await post(s.base,good)).status,200);
    assert.equal(s.store.data.approvals.length,1);
    assert.equal((await post(s.base,good,{id:'p1',choice:'rejected'})).status,409);
    const status=await (await fetch(s.base+'/status')).json();
    assert.equal(status.advice[0].review,'approved');assert.equal(status.approvalsEnabled,true);
  }finally{await s.close();}
});
