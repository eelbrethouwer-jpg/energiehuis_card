'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {QualityAgent,validateConfig}=require('../agent/quality/agent.cjs');
const {run,cleanEnv,redact}=require('../agent/quality/process.cjs');
const {testCounts,commandVerdict,overall}=require('../agent/quality/verdict.cjs');

const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'quality-test-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
// QUALITY-01: deze tests voeren alleen eigen fixtures uit en staan de host daarom expliciet toe.
const git=(cwd,...args)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.invalid','-c','core.autocrlf=false','-c','commit.gpgsign=false',...args],{cwd,stdio:['ignore','pipe','pipe']}).toString().trim();
function fixture(dir,files){
  const repo=path.join(dir,'repo');fs.mkdirSync(repo,{recursive:true});
  git(repo,'init','-q','-b','main');
  for(const [name,text] of Object.entries(files))fs.writeFileSync(path.join(repo,name),text);
  git(repo,'add','-A');git(repo,'commit','-q','-m','x');
  return repo;
}
const passing="require('node:test')('ok',()=>{});\n";
const failing="require('node:test')('stuk',()=>{throw Error('kapot')});\n";
const agentFor=(dir,repo,commands)=>new QualityAgent({config:validateConfig({stateDir:path.join(dir,'out'),repositories:[{name:'app',path:repo,commands}]}),logger:{error(){}},hostExecution:true});
const nodeTest={id:'tests',kind:'node-test',argv:['node','--test','a.test.cjs']};

test('passing commit gets GO with evidence; on the host it is tested again (QUALITY-03)',async()=>{
  const dir=temp();
  try{
    const repo=fixture(dir,{'a.test.cjs':passing});
    const agent=agentFor(dir,repo,[nodeTest]);
    const first=await agent.assess('app');
    assert.equal(first.status,'GO');assert.equal(first.results[0].counts.pass,1);
    assert.equal(first.sha,git(repo,'rev-parse','HEAD'));
    assert.match(fs.readFileSync(first.file,'utf8'),new RegExp(first.sha));
    assert.equal((await agentFor(dir,repo,[nodeTest]).assess('app')).reused,undefined);
    assert.equal((await agent.assess('app',{force:true})).reused,undefined);
    assert.equal(agent.audit.verify().ok,true);
  }finally{clean(dir);}
});
test('failing tests give NO_GO; only committed content is tested',async()=>{
  const dir=temp();
  try{
    const repo=fixture(dir,{'a.test.cjs':failing});
    fs.writeFileSync(path.join(repo,'a.test.cjs'),passing);
    const result=await agentFor(dir,repo,[nodeTest]).assess('app');
    assert.equal(result.status,'NO_GO');assert.equal(result.results[0].verdict,'failed');
    assert.match(fs.readFileSync(result.file,'utf8'),/kapot/);
  }finally{clean(dir);}
});
test('flaky is reported and never counted as passed',async()=>{
  const dir=temp();
  try{
    const marker=path.join(dir,'seen').replace(/\\/g,'/');
    const script=`const fs=require('fs');if(!fs.existsSync('${marker}')){fs.writeFileSync('${marker}','');process.exit(1);}`;
    const repo=fixture(dir,{'f.cjs':script});
    const agent=agentFor(dir,repo,[{id:'wankel',argv:['node','f.cjs']}]);
    const result=await agent.assess('app');
    assert.equal(result.results[0].verdict,'flaky');assert.equal(result.status,'INCOMPLETE');
    assert.deepEqual(agent.flaky('app'),{wankel:1});
  }finally{clean(dir);}
});
test('timeout, missing program, missing file and zero tests are not passes',async()=>{
  const dir=temp();
  try{
    const repo=fixture(dir,{'slow.cjs':'setInterval(()=>{},1000);','leeg.test.cjs':''});
    const result=await agentFor(dir,repo,[
      {id:'slow',argv:['node','slow.cjs'],timeoutSeconds:1},
      {id:'weg',argv:['bestaat-niet-xyz']},
      {id:'mist',argv:['node','x.cjs'],requiresFile:'node_modules/playwright'},
      {id:'leeg',kind:'node-test',argv:['node','--test','niets-*.test.cjs']}
    ]).assess('app');
    assert.deepEqual(result.results.map(r=>r.verdict).slice(0,3),['timeout','error','not_run']);
    assert.notEqual(result.results[3].verdict,'passed');
    assert.equal(result.status,'NO_GO');
  }finally{clean(dir);}
});
test('tested code sees no tokens or user profile',async()=>{
  const dir=temp();
  try{
    const env=cleanEnv(path.join(dir,'home'),{TZ:'UTC'},{PATH:process.env.PATH,HA_TOKEN:'x',GITHUB_TOKEN:'y',USERPROFILE:'C:/echt',HOME:'/echt'});
    assert.equal(env.HA_TOKEN,undefined);assert.equal(env.GITHUB_TOKEN,undefined);
    assert.equal(env.HOME,path.join(dir,'home'));assert.equal(env.USERPROFILE,env.HOME);
    const result=await run(['node','-e','console.log("ghp_"+"a".repeat(30), process.env.GITHUB_TOKEN)'],{cwd:dir,env,timeoutMs:20000});
    assert.equal(result.output.trim(),'[verwijderd] undefined');
    // Git Bash op Windows laat TZ-waarden vallen; de agent geeft ze rechtstreeks door.
    const zone=await run(['node','-p','process.env.TZ'],{cwd:dir,env:cleanEnv(path.join(dir,'home'),{TZ:'America/New_York'}),timeoutMs:20000});
    assert.equal(zone.output.trim(),'America/New_York');
    assert.equal(redact('Authorization: Bearer abcdefghijklmnop'),'Authorization: Bearer [verwijderd]');
  }finally{clean(dir);}
});
test('verdicts are strict',()=>{
  assert.equal(testCounts('ℹ tests 3\nℹ pass 2\nℹ fail 1\n').fail,1);
  assert.equal(testCounts('# tests 2\n# pass 2\n').pass,2);
  assert.equal(testCounts('niets'),null);
  assert.equal(commandVerdict({kind:'node-test'},{code:0,output:''}).verdict,'error');
  assert.equal(commandVerdict({kind:'node-test'},{code:0,output:'ℹ tests 0\nℹ pass 0\n'}).verdict,'error');
  assert.equal(overall([]),'INCOMPLETE');
  assert.equal(overall([{verdict:'passed'},{verdict:'not_run'}]),'INCOMPLETE');
});
test('configuration refuses secrets, shell strings and odd sources',()=>{
  const base={name:'a',github:'o/a',commands:[{id:'t',argv:['node']}]};
  const bad=patch=>()=>validateConfig({repositories:[{...base,...patch}]});
  assert.throws(bad({commands:[{id:'t',argv:'node --test'}]}),/argv/);
  assert.throws(bad({commands:[{id:'t',argv:['node'],env:{HA_TOKEN:'x'}}]}),/secrets/);
  assert.throws(bad({github:'https://evil/x'}),/owner\/name/);
  assert.throws(bad({ref:'--upload-pack=x'}),/invalid ref/);
  assert.throws(bad({name:'..'}),/name/);
  assert.throws(bad({path:'relatief',github:undefined}),/absolute/);
  assert.equal(validateConfig({repositories:[base]}).allowUnattended,false);
});
