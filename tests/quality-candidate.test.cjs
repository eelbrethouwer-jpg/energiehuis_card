'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {QualityAgent,validateConfig}=require('../agent/quality/agent.cjs');
const {weakening}=require('../agent/quality/candidate.cjs');
const runner=require('../agent/quality/process.cjs');

// Nagebootste worker: draait op de host. Echte afscherming wordt hier niet getest (zie run.cjs verify).
const worker={isolated:true,profile:()=>({provider:'container',image:'test@sha256:'+'a'.repeat(64)}),
  run:(argv,{source,env,timeoutMs,home})=>runner.run(argv,{cwd:source,env:runner.cleanEnv(home,env),timeoutMs})};
const CHECK=`const test=require('node:test'),a=require('node:assert'),v=require('./waarde.cjs');`;
function repository(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qc-'));
  const git=(...args)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@invalid','-c','commit.gpgsign=false',...args],{cwd:dir,encoding:'utf8'});
  const commit=files=>{for(const [name,text] of Object.entries(files)){const f=path.join(dir,name);if(text===null)fs.rmSync(f);else{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text);}}git('add','-A');git('commit','-qm','x');};
  git('init','-q','-b','main');
  commit({'waarde.cjs':'module.exports=1;\n','tests/a.test.cjs':CHECK.replace('./','../')+"\ntest('een',()=>a.ok(v>0));\ntest('twee',()=>a.ok(v<10));\n"});
  const branch=(name,files)=>{git('checkout','-q','-b',name,'main');commit(files);git('checkout','-q','main');};
  return {dir,git,commit,branch};
}
function agent(repo,extra={}){
  const config=validateConfig({stateDir:fs.mkdtempSync(path.join(os.tmpdir(),'qs-')),isolation:{provider:'container',image:'test@sha256:'+'a'.repeat(64)},
    repositories:[{name:'r',path:repo.dir,commands:[{id:'t',kind:'node-test',argv:['node','--test','tests/a.test.cjs']}],candidates:{prefixes:['claude/']},...extra}]});
  return new QualityAgent({config,adapter:worker,attestor:async()=>({ok:true,failures:[],report:{node:'v1-image'}})});
}
test('kandidaat: het samengevoegde resultaat wordt getest en een nette wijziging krijgt GO',async()=>{
  const repo=repository();repo.branch('claude/goed',{'waarde.cjs':'module.exports=2;\n'});
  repo.commit({'ander.txt':'main is verder\n'});
  const run=await agent(repo).assess('r',{candidate:'claude/goed'});
  assert.equal(run.status,'GO');assert.equal(run.candidate.branch,'claude/goed');assert.deepEqual(run.warnings,[]);
  assert.equal(run.environment.node,'v1-image');
  assert.match(fs.readFileSync(run.file,'utf8'),/Kandidaat: `claude\/goed`, getest na samenvoegen/);
});
test('kandidaat: conflicten met de basis geven NO_GO zonder tests te draaien',async()=>{
  const repo=repository();repo.branch('claude/botst',{'waarde.cjs':'module.exports=2;\n'});
  repo.commit({'waarde.cjs':'module.exports=3;\n'});
  const run=await agent(repo).assess('r',{candidate:'claude/botst'});
  assert.equal(run.status,'NO_GO');assert.deepEqual(run.results.map(r=>r.id),['samenvoegen']);assert.match(run.results[0].reason,/waarde\.cjs/);
});
test('kandidaat: een fout wordt toegeschreven aan de kandidaat of aan de basis',async()=>{
  const repo=repository();repo.branch('claude/stuk',{'waarde.cjs':'module.exports=20;\n'});
  const run=await agent(repo).assess('r',{candidate:'claude/stuk'});
  assert.equal(run.status,'NO_GO');assert.equal(run.results[0].alsoOnBase,false);assert.match(run.results[0].reason,/nieuw door deze kandidaat/);
  repo.commit({'waarde.cjs':'module.exports=-1;\n'});
  repo.branch('claude/erft',{'ander.txt':'x\n'});
  const inherited=await agent(repo).assess('r',{candidate:'claude/erft'});
  assert.equal(inherited.results[0].alsoOnBase,true);assert.equal(inherited.status,'NO_GO');
});
test('kandidaat: geslaagd door verzwakte tests is geen GO',async()=>{
  const repo=repository();
  repo.branch('claude/uit',{'waarde.cjs':'module.exports=20;\n','tests/a.test.cjs':CHECK.replace('./','../')+"\ntest('een',()=>a.ok(v>0));\ntest('twee',{skip:true},()=>a.ok(v<10));\n"});
  const skipped=await agent(repo,{commands:[{id:'t',kind:'node-test',allowedSkips:1,argv:['node','--test','tests/a.test.cjs']}]}).assess('r',{candidate:'claude/uit'});
  assert.equal(skipped.status,'INCOMPLETE');assert.match(skipped.warnings.join(),/uitgezet/);
  repo.branch('claude/weg',{'waarde.cjs':'module.exports=20;\n','tests/a.test.cjs':CHECK.replace('./','../')+"\ntest('een',()=>a.ok(v>0));\n"});
  const removed=await agent(repo).assess('r',{candidate:'claude/weg'});
  assert.equal(removed.status,'INCOMPLETE');assert.match(removed.warnings.join(),/Minder testdeclaraties.*2 → 1/);
});
test('verzwakking: verwijderde bestanden, only en testconfiguratie; hernoemen is geen verlies',()=>{
  const one="test('a',()=>{});\n";
  assert.match(weakening([{status:'D',path:'tests/a.test.cjs',before:one,after:''}]).warnings.join(),/verwijderd/);
  assert.match(weakening([{status:'M',path:'x.spec.js',before:one,after:one+"test.only('b',()=>{});\n"}]).warnings.join(),/beperkt/);
  assert.deepEqual(weakening([{status:'R',path:'tests/b.test.cjs',from:'tests/a.test.cjs',before:one,after:one}]).warnings,[]);
  assert.deepEqual(weakening([{status:'M',path:'tests/a.test.cjs',before:one,after:one+"const x={skip:false};\n"}]).warnings,[]);
  const config=weakening([{status:'M',path:'package.json'},{status:'M',path:'.github/workflows/ci.yml'}]);
  assert.equal(config.notes.length,2);assert.deepEqual(config.warnings,[]);
});
test('kandidaat: nooit op de host en alleen geldige branchnamen',async()=>{
  const repo=repository(),config=agent(repo).config;
  const host=new QualityAgent({config:{...config,isolation:{provider:'none'}},adapter:null,hostExecution:true});
  await assert.rejects(host.assess('r',{candidate:'claude/x'}),/afgeschermde worker/);
  await assert.rejects(agent(repo).assess('r',{candidate:'--upload-pack=x'}),/Invalid candidate/);
  await assert.rejects(agent(repo).assess('r',{candidate:'a..b'}),/Invalid candidate/);
});
test('kandidaten: alleen recente, niet samengevoegde branches met een toegestaan voorvoegsel',async()=>{
  const repo=repository();
  repo.branch('claude/open',{'een.txt':'1'});repo.branch('claude/klaar',{'twee.txt':'2'});repo.branch('feature/anders',{'drie.txt':'3'});
  repo.git('merge','-q','--no-ff','claude/klaar','-m','m');
  assert.deepEqual(await agent(repo).candidates('r'),['claude/open']);
  assert.deepEqual(await agent(repo,{candidates:null}).candidates('r'),[]);
  assert.throws(()=>agent(repo,{candidates:{prefixes:[]}}),/prefixes/);
});
test('kandidaat: een aangepast controleprogramma wordt gemeld en bijzondere bestandsnamen breken niets',async()=>{
  const repo=repository();repo.commit({'scripts/check.cjs':'process.exit(1);\n'});
  repo.branch('claude/omzeild',{'scripts/check.cjs':'process.exit(0);\n','tests/één test.test.cjs':"const test=require('node:test');test('x',()=>{});\n"});
  const run=await agent(repo,{commands:[{id:'c',argv:['node','scripts/check.cjs']}]}).assess('r',{candidate:'claude/omzeild'});
  assert.equal(run.status,'GO');assert.match(run.notes.join(),/Controleprogramma gewijzigd.*scripts\/check\.cjs/);
});
