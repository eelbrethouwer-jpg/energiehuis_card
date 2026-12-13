'use strict';
const {versionOf}=require('../agent/core/approvals.cjs');
const current=(store,id)=>({version:versionOf(store.data.decisions.find(d=>d.id===id))});
// Regressietests voor reviewbevindingen CORE-01, CORE-02 en CORE-03 (review 13-12-2026).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {JsonStore,acquireLock}=require('../agent/lib.cjs');
const {AuditLog}=require('../agent/core/audit.cjs');

const root=path.resolve(__dirname,'..').replace(/\\/g,'/');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'rem-core-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true});
const time=Date.parse('2026-12-13T10:00:00Z');
const decision=id=>({id,kind:'budget',createdAt:new Date(time).toISOString()});
// Echte parallelle processen: elk kind wacht op hetzelfde startsein en werkt dan tegelijk.
function parallel(dir,scripts){
  const go=path.join(dir,'go').replace(/\\/g,'/');
  const running=scripts.map(script=>new Promise(resolve=>{
    const prelude=`const fs=require('fs');const ready=()=>fs.existsSync(${JSON.stringify(go)});`+
      `process.stdout.write('ready\\n');while(!ready())Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,2);`;
    const child=spawn(process.execPath,['-e',prelude+script],{cwd:root,stdio:['ignore','pipe','pipe']});
    let out='',err='',isReady;const readied=new Promise(r=>{isReady=r;});
    child.stdout.on('data',d=>{out+=d;if(out.includes('ready'))isReady();});child.stderr.on('data',d=>{err+=d;});
    child.on('close',code=>{isReady();resolve({code,out,err});});
    child.readied=readied;running_children.push(child);
  }));
  const children=running_children.splice(0);
  return Promise.all(children.map(c=>c.readied)).then(()=>{fs.writeFileSync(go,'');return Promise.all(running);});
}
const running_children=[];
const lib=JSON.stringify(root+'/agent/lib.cjs');
const approvals=JSON.stringify(root+'/agent/core/approvals.cjs');
const storeScript=(file,body)=>`const {versionOf}=require(${approvals});const current=(store,id)=>({version:versionOf(store.data.decisions.find(d=>d.id===id))});const {JsonStore}=require(${lib});const s=new JsonStore(${JSON.stringify(file)});s.load();${body}`;

test('CORE-01 a review by another process does not overwrite a newer analysis',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json');
    const service=new JsonStore(file);service.load();service.addDecision(decision('x'));
    const cli=new JsonStore(file);cli.load();
    service.data.latest={at:'2026-12-13T10:05:00Z'};service.data.agent.status='active';service.save();
    cli.review('x','approved',time,current(cli,'x'));
    const disk=new JsonStore(file).load();
    assert.equal(disk.latest?.at,'2026-12-13T10:05:00Z','the analysis written by the service was lost');
    assert.equal(disk.approvals.length,1);
  }finally{clean(dir);}
});
test('CORE-01 parallel processes approving different proposals lose no approval',async()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json').replace(/\\/g,'/');
    const seed=new JsonStore(file);seed.load();for(let i=0;i<48;i++)seed.addDecision(decision('d'+i));
    const results=await parallel(dir,[0,1,2,3].map(n=>storeScript(file,`for(let i=${n*12};i<${n*12+12};i++){s.load();s.review('d'+i,'approved',${time},current(s,'d'+i));}`)));
    for(const r of results)assert.equal(r.code,0,r.err);
    assert.equal(new JsonStore(file).load().approvals.length,48);
  }finally{clean(dir);}
});
test('CORE-01 opposite final choices from parallel processes leave exactly one decision',async()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json').replace(/\\/g,'/');
    const seed=new JsonStore(file);seed.load();for(let i=0;i<20;i++)seed.addDecision(decision('d'+i));
    const body=choice=>`for(let i=0;i<20;i++){try{s.load();s.review('d'+i,${JSON.stringify(choice)},${time},current(s,'d'+i));}catch(e){if(!/Already reviewed/.test(e.message))throw e;}}`;
    const results=await parallel(dir,[storeScript(file,body('approved')),storeScript(file,body('rejected'))]);
    for(const r of results)assert.equal(r.code,0,r.err);
    const approvals=new JsonStore(file).load().approvals;
    assert.equal(approvals.length,20);
    assert.equal(new Set(approvals.map(a=>a.id)).size,20);
  }finally{clean(dir);}
});
test('CORE-01 repeating the same choice is idempotent',()=>{
  const dir=temp();
  try{
    const store=new JsonStore(path.join(dir,'state.json'));store.load();store.addDecision(decision('x'));
    const first=store.review('x','approved',time,current(store,'x')),second=store.review('x','approved',time+5000,current(store,'x'));
    assert.deepEqual(second,first);assert.equal(store.data.approvals.length,1);
    assert.throws(()=>store.review('x','rejected',time,current(store,'x')),/Already reviewed/);
  }finally{clean(dir);}
});
test('CORE-01 a process killed while holding the lock does not block the next one',async()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json').replace(/\\/g,'/');
    const child=spawn(process.execPath,['-e',`require(${lib}).acquireLock(${JSON.stringify(file)});process.stdout.write('held');setInterval(()=>{},1000);`],{stdio:['ignore','pipe','inherit']});
    await new Promise(resolve=>child.stdout.once('data',resolve));
    assert.throws(()=>acquireLock(file),/already running|lock is held/i);
    child.kill('SIGKILL');await new Promise(resolve=>child.once('close',resolve));
    acquireLock(file)();
  }finally{clean(dir);}
});
test('CORE-01 a leftover lock with our own PID (container restart) or no content is recovered',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json');
    fs.writeFileSync(file+'.lock',String(process.pid));acquireLock(file)();
    fs.writeFileSync(file+'.lock','');const old=new Date(Date.now()-60000);fs.utimesSync(file+'.lock',old,old);acquireLock(file)();
    const release=acquireLock(file);assert.throws(()=>acquireLock(file),/already running|lock is held/i);release();
  }finally{clean(dir);}
});

test('CORE-02 parallel writers keep one intact audit chain',async()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'a.jsonl').replace(/\\/g,'/');
    const script=`const {AuditLog}=require(${JSON.stringify(root+'/agent/core/audit.cjs')});const log=new AuditLog(${JSON.stringify(file)});for(let i=0;i<60;i++)log.append({type:'t',i});`;
    const results=await parallel(dir,[script,script,script]);
    for(const r of results)assert.equal(r.code,0,r.err);
    assert.deepEqual(new AuditLog(file).verify(),{ok:true,records:180});
  }finally{clean(dir);}
});
test('CORE-02 two instances taking turns keep the chain intact',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'a.jsonl'),a=new AuditLog(file),b=new AuditLog(file);
    a.append({type:'1'});b.append({type:'2'});a.append({type:'3'});
    assert.equal(new AuditLog(file).verify().ok,true);
  }finally{clean(dir);}
});
test('CORE-02 verification covers the rotated file and detects removed or changed lines',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'a.jsonl'),log=new AuditLog(file,{maxBytes:600});
    for(let i=0;i<6;i++)log.append({type:'t',i});
    assert.ok(fs.existsSync(file+'.1'),'rotation did not happen');
    assert.equal(log.verify().ok,true);
    const kept=fs.readFileSync(file+'.1','utf8');
    fs.writeFileSync(file+'.1',kept.replace('"i":','"i":9'));
    assert.equal(log.verify().ok,false,'a change in the rotated file went unnoticed');
    const lines=kept.trim().split('\n');
    fs.writeFileSync(file+'.1',lines.slice(0,-1).join('\n')+'\n');
    assert.equal(log.verify().ok,false,'a removed line at the rotation boundary went unnoticed');
  }finally{clean(dir);}
});
test('CORE-02 a half written last line is reported and does not swallow the next record',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'a.jsonl');new AuditLog(file).append({type:'one'});
    fs.appendFileSync(file,'{"type":"crash');
    new AuditLog(file).append({type:'two'});
    assert.equal(new AuditLog(file).tail(1)[0].type,'two');
    assert.equal(new AuditLog(file).verify().ok,false);
  }finally{clean(dir);}
});

test('CORE-03 state with only a schema number is completed, with the original preserved',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json');fs.writeFileSync(file,'{"schema":1}');
    const data=new JsonStore(file).loadOrRecover(()=>123);
    assert.equal(typeof data.agent,'object');assert.ok(Array.isArray(data.decisions));
    assert.equal(fs.readFileSync(file+'.invalid-123','utf8'),'{"schema":1}');
  }finally{clean(dir);}
});
test('CORE-03 wrong field types are repaired by the service without losing the valid parts',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json');
    const raw=JSON.stringify({schema:1,agent:'x',observations:{},decisions:[decision('keep'),null,7],approvals:[],outcomes:'no'});
    fs.writeFileSync(file,raw);
    assert.throws(()=>new JsonStore(file).load(),/Invalid state/);
    const data=new JsonStore(file).loadOrRecover(()=>5);
    assert.deepEqual(data.decisions.map(d=>d.id),['keep']);
    assert.deepEqual(data.outcomes,[]);assert.equal(typeof data.agent,'object');
    assert.equal(fs.readFileSync(file+'.invalid-5','utf8'),raw);
    const again=new JsonStore(file);again.load();again.addDecision(decision('next'));
    assert.equal(new JsonStore(file).load().decisions.length,2);
  }finally{clean(dir);}
});
test('CORE-03 an unknown future schema is never overwritten',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json'),raw='{"schema":2,"future":true}';fs.writeFileSync(file,raw);
    assert.throws(()=>new JsonStore(file).loadOrRecover(),/Unsupported state schema/);
    assert.equal(fs.readFileSync(file,'utf8'),raw);
    assert.deepEqual(fs.readdirSync(dir),['state.json']);
  }finally{clean(dir);}
});
test('CORE-03 history with a schema number only does not stay broken',()=>{
  const dir=temp();
  try{
    const {History}=require('../agent/energy/history.cjs');
    const file=path.join(dir,'h.json');fs.writeFileSync(file,'{"schema":1}');
    const history=new History(file,{clock:()=>9});
    history.setQuarter('net',time,100);history.prune(time);history.save();
    assert.equal(fs.readFileSync(file+'.invalid-9','utf8'),'{"schema":1}');
  }finally{clean(dir);}
});
test('CORE-01 analysis writes and approvals running at the same time both survive',async()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json').replace(/\\/g,'/');
    const seed=new JsonStore(file);seed.load();for(let i=0;i<20;i++)seed.addDecision(decision('d'+i));
    const results=await parallel(dir,[
      storeScript(file,`for(let i=1;i<=40;i++){s.data.latest={run:i};s.save();s.addObservation({at:String(i),kind:'n'});}`),
      storeScript(file,`for(let i=0;i<20;i++){s.load();s.review('d'+i,'approved',${time},current(s,'d'+i));}`)]);
    for(const r of results)assert.equal(r.code,0,r.err);
    const data=new JsonStore(file).load();
    assert.equal(data.approvals.length,20);assert.equal(data.latest.run,40);assert.equal(data.observations.length,40);
  }finally{clean(dir);}
});
test('CORE-01 a process killed while writing leaves valid state that the next process can change',async()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json').replace(/\\/g,'/');
    const seed=new JsonStore(file);seed.load();seed.addDecision(decision('keep'));
    for(let round=0;round<3;round++){
      const child=spawn(process.execPath,['-e',storeScript(file,`process.stdout.write('go');for(let i=0;;i++){s.data.latest={i,pad:'x'.repeat(200000)};s.save();}`)],{cwd:root,stdio:['ignore','pipe','inherit']});
      await new Promise(resolve=>child.stdout.once('data',resolve));
      await new Promise(resolve=>setTimeout(resolve,40+round*30));
      child.kill('SIGKILL');await new Promise(resolve=>child.once('close',resolve));
      const next=new JsonStore(file);next.load();
      assert.equal(next.data.decisions[0].id,'keep');next.addObservation({at:String(round),kind:'after'});
    }
    assert.equal(new JsonStore(file).load().observations.length,3);
  }finally{clean(dir);}
});
