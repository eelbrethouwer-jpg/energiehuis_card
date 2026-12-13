'use strict';
// Regressietests QUALITY-01. De containerruntime is een fixture: dit bewijst het gedrag van de adapter en de
// proeven, niet de isolatie van een echte worker.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const {QualityAgent,validateConfig}=require('../agent/quality/agent.cjs');

const isolationModule=()=>require('../agent/quality/isolation.cjs');
const root=path.resolve(__dirname,'..');
const fixture=path.join(__dirname,'fixtures-agent','fake-runtime.cjs');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'rem-iso-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const git=(cwd,...args)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.invalid','-c','core.autocrlf=false','-c','commit.gpgsign=false',...args],{cwd,stdio:['ignore','pipe','pipe']});
const IMAGE='node@sha256:'+'a'.repeat(64);
function repository(dir,script){
  const repo=path.join(dir,'repo');fs.mkdirSync(repo);git(repo,'init','-q','-b','main');
  fs.writeFileSync(path.join(repo,'t.cjs'),script);git(repo,'add','-A');git(repo,'commit','-q','-m','x');return repo;
}
const config=(dir,repo,extra={})=>validateConfig({stateDir:path.join(dir,'out'),repositories:[{name:'app',path:repo,commands:[{id:'t',argv:['node','t.cjs']}]}],...extra});
const adapterFor=(mode,log)=>{const {ContainerAdapter,validateIsolation}=isolationModule();return new ContainerAdapter(validateIsolation({provider:'container',image:IMAGE}),{runtimeArgv:[process.execPath,fixture,mode,log]});};
const marker=dir=>`require('fs').writeFileSync(${JSON.stringify(path.join(dir,'ran-on-host').replace(/\\/g,'/'))},'x');`;

test('QUALITY-01 without an isolation worker nothing runs unless the owner allows the host by hand',async()=>{
  const dir=temp();
  try{
    const repo=repository(dir,marker(dir));
    const agent=new QualityAgent({config:config(dir,repo),logger:{error(){}}});
    await assert.rejects(agent.assess('app'),/--without-isolation/);
    assert.equal(fs.existsSync(path.join(dir,'ran-on-host')),false,'test code ran on the host');
  }finally{clean(dir);}
});
test('QUALITY-01 unattended mode stops fail-closed, even with the flag and host override in the configuration',async()=>{
  const dir=temp();
  try{
    const repo=repository(dir,marker(dir));
    const agent=new QualityAgent({config:config(dir,repo,{allowUnattended:true,hostExecution:true,isolated:true}),unattended:true,hostExecution:true,logger:{error(){}}});
    await assert.rejects(agent.assess('app'),/Onbeheerd testen vereist/);
    const file=path.join(dir,'c.json');
    fs.writeFileSync(file,JSON.stringify({stateDir:'./out2',allowUnattended:true,repositories:[{name:'app',path:repo,commands:[{id:'t',argv:['node','t.cjs']}]}]}));
    const cli=spawnSync(process.execPath,[path.join(root,'agent/quality/run.cjs'),'start',file],{encoding:'utf8',timeout:30000});
    assert.equal(cli.status,1);assert.match(cli.stderr,/afgeschermde testworker/);
    assert.equal(fs.existsSync(path.join(dir,'ran-on-host')),false);
  }finally{clean(dir);}
});
test('QUALITY-01 a runtime that does not actually isolate is rejected by the probes',async()=>{
  const dir=temp();
  try{
    const {attest}=isolationModule();
    const proof=await attest(adapterFor('leaky',path.join(dir,'log')));
    assert.equal(proof.ok,false);
    for(const failure of ['hostbestand leesbaar','schrijven op de host mogelijk','verbinding met hostdienst mogelijk'])assert.ok(proof.failures.includes(failure),failure+' niet gedetecteerd: '+proof.failures);
    const repo=repository(dir,marker(dir));
    const agent=new QualityAgent({config:config(dir,repo),adapter:adapterFor('leaky',path.join(dir,'log2')),logger:{error(){}}});
    await assert.rejects(agent.assess('app'),/Afscherming niet aangetoond/);
    assert.equal(fs.existsSync(path.join(dir,'ran-on-host')),false,'repository code ran before isolation was proven');
  }finally{clean(dir);}
});
test('QUALITY-01 a missing runtime or adapter fails closed',async()=>{
  const {attest,ContainerAdapter,validateIsolation}=isolationModule();
  const missing=new ContainerAdapter(validateIsolation({provider:'container',image:IMAGE}),{runtimeArgv:['bestaat-niet-xyz']});
  for(const adapter of [missing,null]){const proof=await attest(adapter);assert.equal(proof.ok,false);assert.ok(proof.failures.length);}
});
test('QUALITY-01 the container gets no mounts, no network, limits, and only the clean checkout',async()=>{
  const dir=temp();
  try{
    const repo=repository(dir,marker(dir)),log=path.join(dir,'log');
    const agent=new QualityAgent({config:config(dir,repo),adapter:adapterFor('sealed',log),logger:{error(){}}});
    const result=await agent.assess('app');
    assert.equal(result.status,'GO');assert.match(fs.readFileSync(result.file,'utf8'),/afgeschermde container/);
    assert.equal(fs.existsSync(path.join(dir,'ran-on-host')),false);
    const calls=fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse);
    const args=calls.filter(c=>c[0]==='run').at(-1),text=args.join(' ');
    for(const flag of ['--network none','--read-only','--cap-drop ALL','--security-opt no-new-privileges','--user 1000:1000','--memory 2048m','--pids-limit 512','--pull never'])assert.ok(text.includes(flag),flag);
    for(const forbidden of ['-v','--volume','--mount','--privileged','--device'])assert.ok(!args.includes(forbidden),forbidden);
    assert.ok(calls.some(c=>c[0]==='stdin'&&c[1]>1000),'checkout not streamed in');
    assert.equal(calls.filter(c=>c[0]==='rm').length,calls.filter(c=>c[0]==='run').length,'every container is removed');
  }finally{clean(dir);}
});
test('QUALITY-01 a hanging worker times out and the container is removed',async()=>{
  const dir=temp();
  try{
    const log=path.join(dir,'log'),source=path.join(dir,'src');fs.mkdirSync(source);
    const result=await adapterFor('hang',log).run(['node','x'],{source,timeoutMs:1500,home:path.join(dir,'home')});
    assert.equal(result.timedOut,true);
    assert.match(fs.readFileSync(log,'utf8'),/\["rm","-f","eh-quality-/);
  }finally{clean(dir);}
});
test('QUALITY-01 configuration requires a pinned image and a non-root user',()=>{
  const {validateIsolation}=isolationModule();
  assert.equal(validateIsolation(undefined).provider,'none');
  for(const bad of [{provider:'vm'},{provider:'container',image:'node:22'},{provider:'container',image:IMAGE,user:'0:0'},{provider:'container',image:IMAGE,runtime:'sh'},{provider:'container',image:IMAGE,memoryMb:0}])assert.throws(()=>validateIsolation(bad));
});
