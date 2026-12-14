'use strict';
// Tweede herstelronde CORE-01..03 (herreview 13-12-2026).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {acquire}=require('../agent/core/lock.cjs');
const {AuditLog}=require('../agent/core/audit.cjs');
const {History}=require('../agent/energy/history.cjs');
const {JsonStore}=require('../agent/lib.cjs');
const {ProductAgent,validateConfig:productConfig}=require('../agent/product/agent.cjs');
const {QualityAgent,validateConfig:qualityConfig}=require('../agent/quality/agent.cjs');

const root=path.resolve(__dirname,'..').replace(/\\/g,'/');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'h2-store-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const old=file=>{const at=new Date(Date.now()-3600000);fs.utimesSync(file,at,at);};
// Een ander proces dat de lock houdt en (voor de test) "gepauzeerd" blijft tot het gestopt wordt.
function holder(file){
  const child=spawn(process.execPath,['-e',`require(${JSON.stringify(root+'/agent/core/lock.cjs')}).acquire(${JSON.stringify(file.replace(/\\/g,'/'))});process.stdout.write('held\\n');setInterval(()=>{},1000);`],{stdio:['ignore','pipe','inherit']});
  return new Promise(resolve=>child.stdout.once('data',()=>resolve({child,stop:()=>new Promise(done=>{child.once('close',done);child.kill('SIGKILL');})})));
}

test('CORE-01 a live owner is never displaced because its lock looks old',async()=>{
  const dir=temp(),file=path.join(dir,'x.lock');
  try{
    const a=await holder(file);old(file);
    try{
      for(const options of [{},{staleMs:1},{timeoutMs:200,staleMs:100}])assert.throws(()=>acquire(file,options),{code:'ELOCKED'});
    }finally{await a.stop();}
    // Na het einde van de eigenaar is de lock wel over te nemen.
    acquire(file,{timeoutMs:2000}).release();
  }finally{clean(dir);}
});
test('CORE-01 a reused process id does not keep a stale lock alive',async()=>{
  const dir=temp(),file=path.join(dir,'x.lock');
  const other=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
  try{
    // Lock van een uur geleden met het PID van een proces dat pas daarna startte.
    fs.writeFileSync(file,`${other.pid}\noud\n`);old(file);
    acquire(file,{timeoutMs:5000}).release();
  }finally{other.kill('SIGKILL');clean(dir);}
});
test('CORE-02 an old-looking audit lock of a live writer is not taken over and the chain stays whole',async()=>{
  const dir=temp(),file=path.join(dir,'audit.jsonl');
  try{
    const log=new AuditLog(file);log.append({type:'first'});
    const a=await holder(file+'.lock');old(file+'.lock');
    const other=spawn(process.execPath,['-e',`const {AuditLog}=require(${JSON.stringify(root+'/agent/core/audit.cjs')});new AuditLog(${JSON.stringify(file.replace(/\\/g,'/'))}).append({type:'second'});`],{stdio:'ignore'});
    const closed=new Promise(resolve=>other.once('close',resolve));
    await new Promise(resolve=>setTimeout(resolve,1500));
    const written=fs.readFileSync(file,'utf8').trim().split('\n').length;
    await a.stop();
    assert.equal(written,1,'written while another process held the lock');
    assert.equal(await closed,0);
    assert.deepEqual(log.verify(),{ok:true,records:2});
  }finally{clean(dir);}
});

const H='2026-12-13T09:00:00.000Z';
test('CORE-03 valid JSON with invalid nested history does not crash and keeps the original',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'history.json');
    fs.writeFileSync(file,JSON.stringify({schema:1,hours:{[H]:{net:'ongeldig',solar:[1,null,'x',2],origin:{solar:'x'}},'geen-tijd':{net:[1,1,1,1]},['2026-12-13T08:00:00.000Z']:{net:[5,null,null,null]}},days:{'2026-12-13':{electricityCostToday:'veel'},rommel:{gasToday:1}},months:{'2026-12':{electricityMonth:{},electricityMonthAt:H}},backfilledAt:null}));
    const history=new History(file);
    const from=Date.parse('2026-12-13T00:00:00Z'),to=from+86400000;
    assert.deepEqual(history.hourly('net',from,to).map(r=>r.value),[5]);
    assert.doesNotThrow(()=>history.hourly('solar',from,to));
    assert.doesNotThrow(()=>history.completeDays('electricityCostToday',to+86400000,14));
    assert.ok(fs.readdirSync(dir).some(n=>n.startsWith('history.json.invalid-')),'origineel niet bewaard');
  }finally{clean(dir);}
});
test('CORE-03 invalid nested fields in the state file are recovered, not silently dropped',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'state.json');
    fs.writeFileSync(file,JSON.stringify({schema:1,agent:{},observations:[],decisions:[{id:'goed',kind:'budget'},{id:'plan',kind:'charge_plan',departAt:H,blocks:'x'}],approvals:[{id:'goed'}],outcomes:[],memory:{forecasts:'x'}}));
    assert.throws(()=>new JsonStore(file).load(),/Invalid state/);
    const data=new JsonStore(file).loadOrRecover();
    assert.deepEqual(data.decisions.map(d=>d.id),['goed']);assert.deepEqual(data.approvals,[]);assert.deepEqual(data.memory,{});
    assert.ok(fs.readdirSync(dir).some(n=>n.startsWith('state.json.invalid-')));
  }finally{clean(dir);}
});
test('CORE-03 product and quality state with invalid nested fields is repaired without crashing',()=>{
  const dir=temp();
  try{
    fs.writeFileSync(path.join(dir,'product-state.json'),JSON.stringify({schema:1,repos:{'a/b':'x','c/d':{failures:0,private:false,data:{pulls:'x'}}},snapshot:{'a/b':{pulls:'x'}},previous:{snapshot:'x'}}));
    const product=new ProductAgent({config:productConfig({repositories:['a/b'],stateDir:dir}),reader:{}});
    assert.doesNotThrow(()=>product.purgePrivate());
    assert.equal(product.state.repos['a/b'],undefined);assert.equal(product.state.repos['c/d'].data,null);assert.deepEqual(product.state.snapshot,{});
    fs.writeFileSync(path.join(dir,'quality-state.json'),JSON.stringify({schema:1,runs:[{name:'x',sha:'abc',results:[null]},{name:'y',sha:'def',results:[{id:'t',verdict:'flaky'}]}]}));
    const quality=new QualityAgent({config:qualityConfig({stateDir:dir,repositories:[{name:'y',path:dir,commands:[{id:'t',argv:['node','t.cjs']}]}]})});
    assert.deepEqual(quality.flaky('y'),{t:1});assert.doesNotThrow(()=>quality.flaky('x'));
    assert.ok(fs.readdirSync(dir).filter(n=>n.includes('.invalid-')).length>=2);
  }finally{clean(dir);}
});
