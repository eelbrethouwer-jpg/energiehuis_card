'use strict';
// Derde ronde na de nachtreview van 14-12-2026 01:00: ENERGY-06, ENERGY-09, QUALITY-01, CORE-03 en PRODUCT-01.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const {JsonStore,EnergyAgent,validateConfig}=require('../agent/lib.cjs');
const {versionOf,reviewState}=require('../agent/core/approvals.cjs');
const {trackAccuracy}=require('../agent/energy/forecast.cjs');
const {QualityAgent,validateConfig:qualityConfig}=require('../agent/quality/agent.cjs');
const {ContainerAdapter,validateIsolation,attest}=require('../agent/quality/isolation.cjs');
const {ProductAgent,validateConfig:productConfig}=require('../agent/product/agent.cjs');
const {GitHubReader}=require('../agent/product/github.cjs');

const root=path.resolve(__dirname,'..');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'h3-'));
const clean=dir=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200});
const NOW=Date.parse('2026-12-14T01:00:00Z'),H=3600000,DAY=86400000;
const iso=t=>new Date(t).toISOString();

const month=at=>({data:{months:{'2026-10':{electricityMonth:95,electricityMonthAt:at}}}});
const predicted=(extra={})=>({forecasts:{'2026-10':{madeAt:iso(NOW),forecastEur:100,complete:true,components:['electricity'],fixedEur:0,...extra}}});
const settle=(memory,history,forecast={})=>trackAccuracy(memory,forecast,history,Date.parse('2026-11-02T10:00:00Z'),'2026-11')[0];
test('ENERGY-06 a reading at 23:45 with the rest missing is an estimate, never a closed month',()=>{
  // 31 oktober 23:45 in Amsterdam.
  const entry=settle(predicted(),month('2026-10-31T22:45:00Z'));
  assert.equal(entry.realisation,'estimated_final');assert.equal(entry.actualEur,undefined);
  assert.equal(entry.estimatedActualEur,95);assert.equal(entry.estimatedAsOf,'2026-10-31T22:45:00Z');
  assert.equal(settle(predicted(),month('2026-10-31T20:00:00Z')).realisation,'partial');
});
test('ENERGY-06 a changed cost definition makes forecast and reading incomparable',()=>{
  const entry=settle(predicted({fixedIncluded:false}),month('2026-10-31T22:45:00Z'),{fixedIncluded:true});
  assert.equal(entry.realisation,'not_comparable');assert.equal(entry.estimatedActualEur,undefined);
});

const proposal=extra=>({id:'a',kind:'budget',createdAt:iso(NOW),expiresAt:iso(NOW+DAY),...extra});
test('ENERGY-09 an old approval is shown as history, not as the current state',()=>{
  const approvals=[{id:'a',choice:'approved',at:iso(NOW)}];
  assert.equal(reviewState(proposal(),approvals,NOW),'approved');
  assert.equal(reviewState(proposal(),approvals,NOW+2*DAY),'expired');
  assert.equal(reviewState(proposal({supersededBy:'b'}),approvals,NOW),'superseded');
});
test('ENERGY-09 command line status shows validity and the historic choice separately',()=>{
  const dir=temp();
  try{
    const config=path.join(dir,'config.json');
    fs.writeFileSync(config,JSON.stringify({homeAssistantUrl:'http://127.0.0.1:1',entities:{}}));
    const store=new JsonStore(path.join(dir,'agent-state.json'));store.load();
    store.addDecision(proposal({expiresAt:iso(Date.now()+DAY)}));
    store.review('a','approved',Date.now(),{version:versionOf(store.data.decisions[0])});
    // Rechtstreeks in het bestand: de opslag zelf wijzigt een bestaand voorstel nooit.
    const raw=JSON.parse(fs.readFileSync(store.file,'utf8'));raw.decisions[0].expiresAt=iso(Date.now()-H);fs.writeFileSync(store.file,JSON.stringify(raw));
    const run=spawnSync(process.execPath,[path.join(root,'agent/run.cjs'),'status',config],{encoding:'utf8',timeout:30000});
    const [listed]=JSON.parse(run.stdout).decisions;
    assert.equal(listed.review,'expired');assert.equal(listed.choice,'approved');
  }finally{clean(dir);}
});

const fixture=path.join(__dirname,'fixtures-agent','fake-runtime.cjs');
const IMAGE='node@sha256:'+'a'.repeat(64);
const adapterFor=(mode,log,extra={})=>new ContainerAdapter(validateIsolation({provider:'container',image:IMAGE,...extra}),{runtimeArgv:[process.execPath,fixture,mode,log]});
const git=(cwd,...args)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@example.invalid','-c','core.autocrlf=false','-c','commit.gpgsign=false',...args],{cwd,stdio:['ignore','pipe','pipe']});
function repository(dir,name){
  const repo=path.join(dir,name);fs.mkdirSync(repo);git(repo,'init','-q','-b','main');
  fs.writeFileSync(path.join(repo,'t.cjs'),'0;');git(repo,'add','-A');git(repo,'commit','-q','-m','x');return repo;
}
test('QUALITY-01 parallel assessments share one worker without removing each other\'s containers',async()=>{
  const dir=temp();
  try{
    const log=path.join(dir,'log');
    const agent=name=>new QualityAgent({adapter:adapterFor('busy',log),logger:{error(){}},
      config:qualityConfig({stateDir:path.join(dir,'out-'+name),repositories:[{name,path:repository(dir,name),commands:[{id:'t',argv:['node','t.cjs']}]}]})});
    const first=agent('een').assess('een');
    // De tweede ronde start terwijl de testcontainer van de eerste loopt.
    const testing=()=>fs.existsSync(log)&&fs.readFileSync(log,'utf8').includes('"t.cjs"');
    while(!testing())await new Promise(r=>setTimeout(r,25));
    const results=await Promise.all([first,agent('twee').assess('twee')]);
    assert.deepEqual(results.map(r=>r.status),['GO','GO']);
    // Een beoordeling begint met de opruimvraag; die mag niet vallen terwijl een andere ronde een container heeft.
    let open=0;
    for(const call of fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse)){
      if(call[0]==='run')open++;
      if(call[0]==='rm')open--;
      if(call[0]==='ps'&&call.some(a=>String(a).startsWith('label=')))assert.equal(open,0,'opruimronde tijdens een lopende container');
    }
  }finally{clean(dir);}
});
test('QUALITY-01 the probe compares the real limits and user with the configuration',async()=>{
  const dir=temp();
  try{
    // De nagebootste worker meldt 2048 MiB, 512 processen en uid 1000.
    assert.equal((await attest(adapterFor('sealed',path.join(dir,'a')))).ok,true);
    for(const [extra,expected] of [[{memoryMb:1024},/geheugenlimiet/],[{pids:128},/proceslimiet/],[{user:'2000:2000'},/gebruiker/]]){
      const proof=await attest(adapterFor('sealed',path.join(dir,'b'),extra));
      assert.equal(proof.ok,false);assert.match(proof.failures.join(),expected);
    }
    const typed=await attest(adapterFor('strings',path.join(dir,'c')));
    assert.equal(typed.ok,false,'tekst in plaats van getallen is geen bewijs');
  }finally{clean(dir);}
});

test('CORE-03 every store keeps the original and survives nested damage',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'agent-state.json');
    const raw=JSON.stringify({schema:1,agent:{},observations:[null],decisions:[null],approvals:[],outcomes:[5],memory:{},latest:{observations:'x'}});
    fs.writeFileSync(file,raw);
    const store=new JsonStore(file),data=store.loadOrRecover();
    assert.equal(data.latest,undefined);assert.deepEqual([data.observations,data.decisions,data.outcomes],[[],[],[]]);
    const kept=fs.readdirSync(dir).find(n=>n.startsWith('agent-state.json.invalid-'));
    assert.equal(fs.readFileSync(path.join(dir,kept),'utf8'),raw,'origineel ongewijzigd bewaard');
    assert.doesNotThrow(()=>new EnergyAgent({config:validateConfig({homeAssistantUrl:'http://127.0.0.1:1',entities:{}}),reader:{},store}));
  }finally{clean(dir);}
});

test('PRODUCT-01 a failure after the visibility check still records that it is private',async()=>{
  const reply=(status,body)=>({status,ok:status<300,headers:{get:()=>null},json:async()=>body,text:async()=>''});
  const reader=new GitHubReader({fetcher:async url=>url.endsWith('/repos/o/r')?reply(200,{private:true,default_branch:'main'}):reply(403,{})});
  await assert.rejects(reader.repository('o/r',[],{includePrivate:true}),error=>error.private===true);
  const dir=temp();
  try{
    let step=0;
    const agent=new ProductAgent({config:productConfig({repositories:['o/r','o/open'],stateDir:dir,includePrivate:true}),clock:()=>NOW+step*8*DAY,logger:{error(){}},sleep:async()=>{},
      reader:{repository:async name=>{
        if(name==='o/open')return {private:false,branch:'main',head:{sha:'b'.repeat(40),date:iso(NOW)},pulls:[],incomplete:null,limitedUntil:null,release:null,status:null};
        if(step===0)return {private:false,branch:'main',head:{sha:'a'.repeat(40),date:iso(NOW)},pulls:[],incomplete:null,limitedUntil:null,release:null,status:null};
        throw Object.assign(Error('GitHub HTTP 403'),{private:true});}}});
    await agent.run();step=1;await agent.run();
    assert.equal(agent.state.repos['o/r'].private,true);
  }finally{clean(dir);}
});

test('QUALITY-01 the start-up check waits for the worker instead of cleaning up under a running test',async()=>{
  const dir=temp();
  try{
    const log=path.join(dir,'log');
    const agent=name=>new QualityAgent({adapter:adapterFor('busy',log),logger:{error(){}},
      config:qualityConfig({stateDir:path.join(dir,'out-'+name),repositories:[{name,path:repository(dir,name),commands:[{id:'t',argv:['node','t.cjs']}]}]})});
    const running=agent('een').assess('een');
    while(!(fs.existsSync(log)&&fs.readFileSync(log,'utf8').includes('"t.cjs"')))await new Promise(r=>setTimeout(r,25));
    const [proof]=await Promise.all([agent('twee').startupCheck(),running]);
    assert.equal(proof.isolated,true);
    let open=0;
    for(const call of fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse)){
      if(call[0]==='run')open++;
      if(call[0]==='rm')open--;
      if(call[0]==='ps'&&call.some(a=>String(a).startsWith('label=')))assert.equal(open,0,'opruimronde tijdens een lopende container');
    }
    assert.match(fs.readFileSync(path.join(root,'agent/quality/run.cjs'),'utf8'),/agent\.startupCheck\(\)/);
    assert.doesNotMatch(fs.readFileSync(path.join(root,'agent/quality/run.cjs'),'utf8'),/agent\.gate\(\)/);
  }finally{clean(dir);}
});
