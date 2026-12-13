'use strict';
// Regressietests QUALITY-02 t/m 05 (review 13-12-2026). Geheimen hieronder zijn verzonnen.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {QualityAgent,validateConfig}=require('../agent/quality/agent.cjs');
const {run,cleanEnv,redact}=require('../agent/quality/process.cjs');
const {commandVerdict,overall}=require('../agent/quality/verdict.cjs');
const {ContainerAdapter,validateIsolation}=require('../agent/quality/isolation.cjs');

const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'rem-qa-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const git=(cwd,...args)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.invalid','-c','core.autocrlf=false','-c','commit.gpgsign=false',...args],{cwd,stdio:['ignore','pipe','pipe']});
function repository(dir,files){
  const repo=path.join(dir,'repo');fs.mkdirSync(repo,{recursive:true});git(repo,'init','-q','-b','main');
  for(const [name,text] of Object.entries(files))fs.writeFileSync(path.join(repo,name),text);
  git(repo,'add','-A');git(repo,'commit','-q','-m','x');return repo;
}
const configFor=(dir,repo,commands,extra={})=>validateConfig({stateDir:path.join(dir,'out'),repositories:[{name:'app',path:repo,commands}],...extra});
const hostAgent=(dir,repo,commands)=>new QualityAgent({config:configFor(dir,repo,commands),hostExecution:true,logger:{error(){}}});

const summary=(c)=>Object.entries(c).map(([k,v])=>`ℹ ${k} ${v}`).join('\n')+'\nℹ duration_ms 1\n';
const full={tests:10,suites:0,pass:10,fail:0,cancelled:0,skipped:0,todo:0};
const verdict=(output,extra={},code=0)=>commandVerdict({kind:'node-test',...extra},{code,output}).verdict;
test('QUALITY-02 only a complete and consistent summary can pass',()=>{
  assert.equal(verdict(summary(full)),'passed');
  assert.notEqual(verdict('# tests 10\n'),'passed');
  const {pass,...noPass}=full;assert.notEqual(verdict(summary(noPass)),'passed');
  assert.notEqual(verdict(summary({...full,pass:8})),'passed','totals do not add up');
  assert.notEqual(verdict(summary({...full,pass:0,skipped:10})),'passed','everything skipped');
  assert.notEqual(verdict(summary(full).split('\n').slice(0,3).join('\n')),'passed','truncated output');
  assert.notEqual(verdict(summary({...full,tests:0,pass:0})),'passed','no tests');
  assert.equal(verdict(summary({...full,pass:9,fail:1})),'failed');
  assert.notEqual(commandVerdict({kind:'node-test'},{code:null,output:summary(full)}).verdict,'passed','aborted process');
  assert.equal(commandVerdict({kind:'node-test'},{code:0,timedOut:true,output:summary(full)}).verdict,'timeout');
});
test('QUALITY-02 skips are only accepted up to the number the owner allows',()=>{
  const two=summary({...full,pass:8,skipped:2});
  assert.equal(verdict(two),'not_run');
  assert.equal(verdict(two,{allowedSkips:2}),'passed');
  assert.equal(verdict(two,{allowedSkips:1}),'not_run');
  assert.equal(verdict(summary(full),{minTests:11}),'error');
  assert.equal(overall([{verdict:'passed'},{verdict:'not_run'}]),'INCOMPLETE');
  const parsed=configFor('/x',process.platform==='win32'?'C:/x':'/x',[{id:'t',kind:'node-test',argv:['node'],allowedSkips:2,minTests:5}]).repositories[0].commands[0];
  assert.equal(parsed.allowedSkips,2);assert.equal(parsed.minTests,5);
});

const IMAGE=c=>'node@sha256:'+c.repeat(64);
const fixture=path.join(__dirname,'fixtures-agent','fake-runtime.cjs');
function sealedAgent(dir,repo,commands,image){
  const isolation={provider:'container',image};
  return new QualityAgent({config:configFor(dir,repo,commands,{isolation}),logger:{error(){}},
    adapter:new ContainerAdapter(validateIsolation(isolation),{runtimeArgv:[process.execPath,fixture,'sealed',path.join(dir,'log')]})});
}
const plain=[{id:'t',argv:['node','t.cjs']}];
test('QUALITY-03 a verdict is only reused for the same pinned environment',async()=>{
  const dir=temp();
  try{
    const repo=repository(dir,{'t.cjs':''});
    assert.equal((await sealedAgent(dir,repo,plain,IMAGE('a')).assess('app')).status,'GO');
    const same=await sealedAgent(dir,repo,plain,IMAGE('a')).assess('app');
    assert.equal(same.reused,true);
    assert.equal((await sealedAgent(dir,repo,plain,IMAGE('b')).assess('app')).reused,undefined,'other image (node, browser, dependencies)');
    assert.equal((await sealedAgent(dir,repo,[{id:'t',argv:['node','t.cjs','x']}],IMAGE('a')).assess('app')).reused,undefined,'other command');
    assert.equal((await sealedAgent(dir,repo,plain,IMAGE('a')).assess('app',{force:true})).reused,undefined);
    const host=hostAgent(path.join(dir,'h'),repo,plain);
    await host.assess('app');
    assert.equal((await hostAgent(path.join(dir,'h'),repo,plain).assess('app')).reused,undefined,'host dependencies cannot be established');
  }finally{clean(dir);}
});

test('QUALITY-04 a retry starts from the same clean checkout',async()=>{
  const dir=temp();
  try{
    const script=`const fs=require('fs');const seen=fs.existsSync('marker');fs.writeFileSync('marker','');fs.appendFileSync('tracked.txt','x');`+
      `if(!seen&&fs.readFileSync('tracked.txt','utf8')==='x')process.exit(1);`;
    const repo=repository(dir,{'f.cjs':script,'tracked.txt':''});
    const result=await hostAgent(dir,repo,[{id:'a',argv:['node','f.cjs']}]).assess('app');
    assert.equal(result.results[0].verdict,'failed','a deterministic failure became '+result.results[0].verdict);
    assert.equal(result.status,'NO_GO');
  }finally{clean(dir);}
});
test('QUALITY-04 a genuinely flaky test is still flaky; a tampered source makes the retry invalid',async()=>{
  const dir=temp();
  try{
    const counter=path.join(dir,'n').replace(/\\/g,'/');
    const flaky=`const fs=require('fs');if(!fs.existsSync('${counter}')){fs.writeFileSync('${counter}','');process.exit(1);}`;
    const tamper="const fs=require('fs');fs.writeFileSync('../../work/marker','');process.exit(1);";
    const repo=repository(dir,{'f.cjs':flaky,'w.cjs':tamper});
    const result=await hostAgent(dir,repo,[{id:'flaky',argv:['node','f.cjs']},{id:'tamper',argv:['node','w.cjs']}]).assess('app');
    assert.equal(result.results[0].verdict,'flaky');
    assert.equal(result.results[1].verdict,'error');assert.match(result.results[1].reason,/schone/i);
  }finally{clean(dir);}
});

test('QUALITY-05 known and recognisable secrets are removed from output, errors and evidence',async()=>{
  const odd='zz~fictief geheim*42',previous=process.env.EH_FAKE_SECRET;
  process.env.EH_FAKE_SECRET=odd;
  const dir=temp();
  try{
    const samples=['ghp_'+'a'.repeat(30),'eyJhbGciOiJ1.eyJpc3MiOiJmaWt0.c2lnbmF0dXVyMTIz','Bearer kort.token1','https://jan:wachtwoord9@example.test/x','HA_TOKEN=abc123def456','"password": "hunter22222"',odd];
    for(const secret of samples){
      const out=redact('voor '+secret+' na');
      for(const part of ['ghp_aaaa','c2lnbmF0','kort.token1','wachtwoord9','abc123def456','hunter22222','fictief geheim'])assert.ok(!out.includes(part),`${part} zichtbaar in ${out}`);
    }
    const script=`process.stdout.write(${JSON.stringify(samples.join('\n'))}+'\\n');process.stderr.write(${JSON.stringify(odd)}+'\\n');process.exit(1);`;
    const repo=repository(dir,{'f.cjs':script});
    const result=await hostAgent(dir,repo,[{id:'leak',argv:['node','f.cjs']}]).assess('app');
    const evidence=fs.readFileSync(result.file,'utf8')+fs.readFileSync(path.join(dir,'out','quality-state.json'),'utf8');
    for(const part of ['ghp_aaaa','kort.token1','wachtwoord9','abc123def456','hunter22222','fictief geheim'])assert.ok(!evidence.includes(part),part+' in bewijsbestand');
  }finally{if(previous===undefined)delete process.env.EH_FAKE_SECRET;else process.env.EH_FAKE_SECRET=previous;clean(dir);}
});
test('QUALITY-05 terminal control characters are stripped and output stays bounded',async()=>{
  const dir=temp();
  try{
    const env=cleanEnv(path.join(dir,'home'));
    const noisy="process.stdout.write('a\\u001b]0;titel\\u0007b\\u001b[2J\\u001b[31mc\\u0000d\\r\\n');process.stdout.write('x'.repeat(100000)+'\\nslot')";
    const result=await run(['node','-e',noisy],{cwd:dir,env,timeoutMs:20000,maxOutput:5000});
    assert.doesNotMatch(result.output,/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
    assert.ok(result.output.length<=5000,String(result.output.length));
    assert.ok(result.output.endsWith('slot'));
    const small=await run(['node','-e',"process.stdout.write('a\\u001b]0;titel\\u0007b\\u001b[31mc')"],{cwd:dir,env,timeoutMs:20000});
    assert.equal(small.output,'abc');
  }finally{clean(dir);}
});
