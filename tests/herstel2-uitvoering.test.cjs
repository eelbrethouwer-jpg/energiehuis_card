'use strict';
// Tweede herstelronde QUALITY-01 (herreview 13-12-2026). De containerruntime is een fixture: dit bewijst het gedrag
// van de adapter, de proeven en de uitvoeringsgrens, niet de isolatie van een echte worker.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {QualityAgent,validateConfig}=require('../agent/quality/agent.cjs');
const {ContainerAdapter,validateIsolation,attest}=require('../agent/quality/isolation.cjs');
const {decide,EFFECTS}=require('../agent/core/policy.cjs');

const fixture=path.join(__dirname,'fixtures-agent','fake-runtime.cjs');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'h2-iso-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const git=(cwd,...args)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.invalid','-c','core.autocrlf=false','-c','commit.gpgsign=false',...args],{cwd,stdio:['ignore','pipe','pipe']});
const IMAGE='node@sha256:'+'a'.repeat(64);
const adapterFor=(mode,dir)=>new ContainerAdapter(validateIsolation({provider:'container',image:IMAGE}),{runtimeArgv:[process.execPath,fixture,mode,path.join(dir,'log')]});
function setup(dir){
  const repo=path.join(dir,'repo');fs.mkdirSync(repo);git(repo,'init','-q','-b','main');
  fs.writeFileSync(path.join(repo,'t.cjs'),`require('fs').writeFileSync(${JSON.stringify(path.join(dir,'ran').replace(/\\/g,'/'))},'x');`);
  git(repo,'add','-A');git(repo,'commit','-q','-m','x');
  return validateConfig({stateDir:path.join(dir,'out'),repositories:[{name:'app',path:repo,commands:[{id:'t',argv:['node','t.cjs']}]}]});
}

test('QUALITY-01 a valid-looking probe report with a non-zero exit code is rejected',async()=>{
  const dir=temp();
  try{const proof=await attest(adapterFor('exit1',dir));assert.equal(proof.ok,false,JSON.stringify(proof.failures));}
  finally{clean(dir);}
});
test('QUALITY-01 a probe that reports and then hangs is rejected as a timeout',async()=>{
  const dir=temp();
  try{const proof=await attest(adapterFor('slow',dir),{timeoutMs:4000});assert.equal(proof.ok,false);assert.match(proof.failures.join(),/tijdslimiet/);}
  finally{clean(dir);}
});
test('QUALITY-01 a container that cannot be removed stops the run',async()=>{
  const dir=temp();
  try{
    const proof=await attest(adapterFor('rmfail',dir));
    assert.equal(proof.ok,false);assert.match(proof.failures.join(),/opruimen/i);
    const agent=new QualityAgent({config:setup(dir),adapter:adapterFor('rmfail',dir),logger:{error(){}}});
    await assert.rejects(agent.assess('app'),/opruimen/i);
  }finally{clean(dir);}
});
test('QUALITY-01 running tests is its own effect class and cannot be invoked around the gate',async()=>{
  assert.ok(EFFECTS.includes('code_execution'));
  for(const other of ['energy','product','pitmaster'])assert.equal(decide(other,'code_execution').allowed,false,other);
  const dir=temp();
  try{
    for(const options of [{},{unattended:true},{hostExecution:true},{adapter:adapterFor('sealed',dir)}]){
      const agent=new QualityAgent({config:setup(fs.mkdtempSync(path.join(dir,'r-'))),logger:{error(){}},...options});
      assert.equal(agent.tools.list().find(t=>t.name==='tests.run').effect,'code_execution');
      assert.throws(()=>agent.tools.invoke('tests.run',['node','-e','0'],{cwd:dir,env:process.env,timeoutMs:5000}),/Tool denied/);
      assert.throws(()=>agent.tools.invoke('tests.run',{},['node','-e','0'],{cwd:dir,env:process.env,timeoutMs:5000}),/Tool denied/);
    }
  }finally{clean(dir);}
});
test('QUALITY-01 the authorised path still works and the grant ends with the assessment',async()=>{
  const dir=temp();
  try{
    let grant;
    const agent=new QualityAgent({config:setup(dir),hostExecution:true,logger:{error(){}}});
    const invoke=agent.tools.invoke.bind(agent.tools);
    agent.tools.invoke=(name,...args)=>{if(name==='tests.run')grant=args[0];return invoke(name,...args);};
    assert.equal((await agent.assess('app')).status,'GO');
    assert.throws(()=>invoke('tests.run',grant,['node','-e','0'],{cwd:dir,env:process.env,timeoutMs:5000}),/Tool denied/);
  }finally{clean(dir);}
});
