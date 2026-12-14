'use strict';
// Tweede herstelronde QUALITY-02, QUALITY-05, PRODUCT-01, PRODUCT-04 en het redirectbesluit (herreview 13-12-2026).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {QualityAgent,validateConfig}=require('../agent/quality/agent.cjs');
const {testCounts,commandVerdict}=require('../agent/quality/verdict.cjs');
const {ProductAgent,validateConfig:productConfig}=require('../agent/product/agent.cjs');
const {GitHubReader}=require('../agent/product/github.cjs');

const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'h2-qp-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const git=(cwd,...args)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.invalid','-c','core.autocrlf=false','-c','commit.gpgsign=false',...args],{cwd,stdio:['ignore','pipe','pipe']});
function repository(dir,files){
  const repo=path.join(dir,'repo');fs.mkdirSync(repo);git(repo,'init','-q','-b','main');
  for(const [name,text] of Object.entries(files))fs.writeFileSync(path.join(repo,name),text);
  git(repo,'add','-A');git(repo,'commit','-q','-m','x');return repo;
}
const NODE_TEST=['node','--test','t.test.cjs'];
const quality=(dir,repo,command={})=>new QualityAgent({hostExecution:true,logger:{error(){}},
  config:validateConfig({stateDir:path.join(dir,'out'),repositories:[{name:'app',path:repo,commands:[{id:'t',argv:NODE_TEST,kind:'node-test',...command}]}]})});
const summary=lines=>['ℹ tests 3','ℹ suites 0',...lines,'ℹ duration_ms 5.5'].join('\n');

test('QUALITY-02 decimal, duplicate and missing totals are never a pass',()=>{
  const good=['ℹ pass 3','ℹ fail 0','ℹ cancelled 0','ℹ skipped 0','ℹ todo 0'];
  assert.equal(commandVerdict({kind:'node-test'},{code:0,output:summary(good)}).verdict,'passed');
  for(const lines of [
    ['ℹ pass 2.5','ℹ fail 0','ℹ cancelled 0','ℹ skipped 0.5','ℹ todo 0'],
    [...good,'ℹ pass 3'],
    ['ℹ pass 3','ℹ fail 0','ℹ skipped 0']
  ])assert.notEqual(commandVerdict({kind:'node-test'},{code:0,output:summary(lines)}).verdict,'passed',lines.join('|'));
  assert.equal(testCounts(summary(good)).pass,3);
});
test('QUALITY-02 the totals come from a controlled reporter, not from text the tests print',async()=>{
  const dir=temp();
  try{
    const fake=summary(['ℹ pass 3','ℹ fail 0','ℹ cancelled 0','ℹ skipped 0','ℹ todo 0']);
    // Eén echte test, veel verzonnen samenvatting.
    const repo=repository(dir,{'t.test.cjs':`const test=require('node:test');process.on('exit',()=>process.stdout.write(${JSON.stringify('\n'+fake+'\n')}));test('echt',()=>{console.log(${JSON.stringify(fake)});});`});
    const run=await quality(dir,repo,{minTests:3}).assess('app');
    assert.equal(run.results[0].counts.tests,1);assert.notEqual(run.status,'GO');
  }finally{clean(dir);}
});
test('QUALITY-02 required tests must have run and passed, skips stay limited',async()=>{
  const dir=temp();
  try{
    const repo=repository(dir,{'t.test.cjs':"const test=require('node:test');const {describe}=require('node:test');describe('veiligheid',()=>{test('a',()=>{});});test('b',{skip:true},()=>{});"});
    const missing=await quality(dir,repo,{requiredTests:['veiligheid','ontbreekt'],allowedSkips:1}).assess('app');
    assert.notEqual(missing.status,'GO');assert.match(missing.results[0].reason,/ontbreekt/);
    const present=await quality(dir,repo,{requiredTests:['veiligheid','a'],allowedSkips:1}).assess('app',{force:true});
    assert.equal(present.status,'GO',present.results[0].reason);
    assert.equal((await quality(dir,repo).assess('app',{force:true})).status,'INCOMPLETE');
    assert.throws(()=>quality(dir,repo,{argv:['npm','test'],requiredTests:['a']}),/requiredTests/);
  }finally{clean(dir);}
});

const TOKEN='ghp_'+'Ab1'.repeat(12);
const everything=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?everything(path.join(dir,e.name)):[fs.readFileSync(path.join(dir,e.name),'utf8')]).join('\n');
test('QUALITY-05 secrets in arguments or environment are refused up front',()=>{
  const dir=temp(),own='zeer-geheime-waarde-123';
  process.env.EH_FAKE_SECRET=own;
  try{
    for(const command of [{argv:['node','t.cjs','--token='+TOKEN]},{argv:['node',own]},{argv:['node','t.cjs'],env:{REPORT_URL:'https://user:'+TOKEN+'@example.invalid'}}])
      assert.throws(()=>validateConfig({stateDir:dir,repositories:[{name:'app',path:dir,commands:[{id:'t',...command}]}]}),/secret/i,JSON.stringify(command));
  }finally{delete process.env.EH_FAKE_SECRET;clean(dir);}
});
test('QUALITY-05 nothing written to disk contains a secret, also from output and older state',async()=>{
  const dir=temp();
  try{
    const out=path.join(dir,'out');fs.mkdirSync(out);
    fs.writeFileSync(path.join(out,'quality-state.json'),JSON.stringify({schema:1,runs:[{name:'app',sha:'a'.repeat(40),status:'GO',fingerprint:JSON.stringify({commands:[{argv:['x',TOKEN]}]}),results:[{id:'oud',verdict:'failed',argv:['x',TOKEN],reason:'token='+TOKEN}]}]}));
    const repo=repository(dir,{'t.test.cjs':`const test=require('node:test');test(${JSON.stringify('naam '+TOKEN)},()=>{throw Error(${JSON.stringify('fout '+TOKEN)});});`});
    const run=await quality(dir,repo).assess('app');
    assert.equal(run.status,'NO_GO');
    const written=everything(out);
    assert.equal(written.includes(TOKEN),false,'token op schijf');
    assert.match(JSON.parse(fs.readFileSync(path.join(out,'quality-state.json'),'utf8')).runs.at(-1).fingerprint,/^[0-9a-f]{64}$/);
  }finally{clean(dir);}
});

const NOW=Date.parse('2026-12-13T10:00:00Z'),H=3600000;
const data=(extra={})=>({private:false,branch:'main',head:{sha:'a'.repeat(40),date:'2026-12-12T10:00:00Z'},pulls:[{number:7,title:'geheim plan',draft:false,createdAt:'2026-12-12T10:00:00Z',updatedAt:'2026-12-12T10:00:00Z'}],incomplete:null,limitedUntil:null,release:null,status:null,...extra});
function product(dir,script){
  const clock={now:NOW};
  const make=()=>new ProductAgent({config:productConfig({repositories:['o/geheim','o/open'],stateDir:dir}),clock:()=>clock.now,logger:{error(){}},sleep:async()=>{},
    reader:{repository:async name=>name==='o/open'?data({pulls:[]}):script()}});
  return {clock,make,agent:make()};
}
test('PRODUCT-01 once private, an outage never brings the old public data back',async()=>{
  const dir=temp();
  try{
    let step=0;
    const p=product(dir,()=>{step++;if(step===1)return data();if(step===2)return {private:true,excluded:true};throw Error('verbinding verbroken');});
    assert.match((await p.agent.run()).text,/geheim plan/);
    for(const hour of [1,2]){
      p.clock.now=NOW+hour*48*H;
      const report=await p.agent.run();
      assert.doesNotMatch(report.text,/geheim/,'rapport '+hour);
    }
    // Status en momentopnamen dragen de laatst bekende zichtbaarheid; wissen gebeurt op verzoek.
    assert.equal(p.agent.state.repos['o/geheim'].private,true);
    assert.equal(p.agent.state.snapshot['o/geheim'].private,true);
    assert.equal(p.agent.purgePrivate(),1);
    assert.doesNotMatch(fs.readFileSync(path.join(dir,'product-state.json'),'utf8'),/geheim plan/);
  }finally{clean(dir);}
});
test('PRODUCT-04 a partial result is retried, also after a restart',async()=>{
  const dir=temp();
  try{
    let partial=true;
    const p=product(dir,()=>partial?data({incomplete:'pagina 2: GitHub HTTP 502'}):data());
    assert.equal((await p.agent.run()).status,'degraded');
    const record=p.agent.state.repos['o/geheim'];
    assert.equal(record.failures,1);assert.ok(Date.parse(record.nextAttempt)>NOW);
    p.agent=p.make();
    assert.equal(p.agent.due(),false);
    p.clock.now=NOW+H+1;assert.equal(p.agent.due(),true);
    partial=false;
    assert.equal((await p.agent.run()).status,'ok');
    assert.equal(p.agent.state.repos['o/geheim'].nextAttempt,null);assert.equal(p.agent.state.repos['o/geheim'].failures,0);
  }finally{clean(dir);}
});
test('GitHub redirects are followed only to the GitHub API, and the token goes nowhere else',async()=>{
  const seen=[];
  const reply=(status,location,body={})=>({status,ok:status>=200&&status<300,headers:{get:n=>n==='location'?location:null},json:async()=>body,text:async()=>''});
  const reader=next=>new GitHubReader({token:'t0ken',fetcher:async(url,options)=>{seen.push([url,options.redirect]);return next(url);}});
  const moved=reader(url=>url.endsWith('/old')?reply(301,'https://api.github.com/repositories/1'):reply(200,null,{ok:true}));
  assert.deepEqual(await moved.get('/repos/o/old'),{ok:true});
  assert.ok(seen.every(([,redirect])=>redirect==='manual'));
  for(const target of ['https://evil.example/x','http://api.github.com/x','https://api.github.com.evil.example/x']){
    seen.length=0;
    await assert.rejects(reader(()=>reply(302,target)).get('/repos/o/r'),/Doorverwijzing/,target);
    assert.equal(seen.length,1,'niet naar '+target);
  }
});
