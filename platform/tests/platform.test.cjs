'use strict';
// RC1-tests van het Agent Platform. Alleen FICTIEVE agents en testdata; geen productieconnectors.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {validateManifest}=require('../runtime/manifest.cjs');
const {Ownership,FencedError}=require('../runtime/ownership.cjs');
const {Supervisor,resolveState,STATES}=require('../runtime/supervisor.cjs');
const {validateConfig,ConfigStore}=require('../runtime/config.cjs');
const {CentralLog}=require('../runtime/logs.cjs');
const {createBackup,verifyBackup}=require('../runtime/backup.cjs');
const {createApi}=require('../api/server.cjs');
const M=require('../fixtures/manifests.cjs');
const root=path.resolve(__dirname,'..');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'plat-'));
const clean=d=>fs.rmSync(d,{recursive:true,force:true,maxRetries:5,retryDelay:100});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=5000)=>{const end=Date.now()+ms;while(Date.now()<end){if(f())return true;await wait(25);}return false;};
const rig=(over={})=>{
  const dir=temp(),own=new Ownership(path.join(dir,'own.db'),{instanceId:'vm-A',...over.own});
  const log=new CentralLog(path.join(dir,'log','platform.jsonl'));
  const sup=new Supervisor({ownership:own,log,root,baseDelayMs:20,...over.sup});
  return {dir,own,log,sup,async done(){await sup.stopAll();own.close();clean(dir);}};
};

test('manifest: geldig, ongeldig en geblokkeerde effecten',()=>{
  assert.equal(validateManifest(M.demoOnline).ok,true);
  const bad=[[{...M.demoOnline,effects:['physical']},/geblokkeerd/],[{...M.demoOnline,effects:['code_execution']},/alleen voor quality/],[{...M.demoOnline,coreVersion:'^1.0.0'},/exacte versie/],
    [{...M.demoOnline,entry:'../x.cjs'},/entry/],[{...M.demoOnline,level:5},/level/],[{...M.demoOnline,extra:1},/onbekend veld/],[{...M.demoOnline,schedule:{intervalSec:5}},/intervalSec/],[{...M.demoOnline,id:'Bad Id'},/id/]];
  for(const [m,re] of bad){const r=validateManifest(m);assert.equal(r.ok,false);assert.match(r.errors.join(),re);}
});

test('fencing: een oude epoch of fence wordt geweigerd; nieuwe overdracht maakt de oude eigenaar ongeldig',()=>{
  const {own,done}=rig();
  try{
    const a=own.acquire('x');assert.equal(own.verify('x',a.epoch,a.fence),true);
    const b=own.acquire('x');assert.equal(b.epoch,a.epoch+1);
    assert.throws(()=>own.verify('x',a.epoch,a.fence),FencedError,'oude epoch');
    assert.throws(()=>own.verify('x',b.epoch,'verkeerd'),FencedError,'verkeerde fence');
    own.beginHandover('x');assert.throws(()=>own.verify('x',b.epoch,b.fence),/niet platform-eigen/);
    own.cancelHandover('x');assert.equal(own.verify('x',b.epoch,b.fence),true);
    assert.throws(()=>own.acquire('y','external:ha-app')&&own.verify('y',1,'x'),FencedError,'extern eigendom is geen platform-eigendom');
  }finally{done();}
});

test('fencing: een gekloonde instantie of een klok die terugloopt start in quarantaine',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'o.db');let now=1_000_000_000_000;
    const first=new Ownership(file,{instanceId:'vm-A',clock:()=>now});first.acquire('x');first.touch();first.close();
    const clone=new Ownership(file,{instanceId:'vm-B',clock:()=>now});
    assert.equal(clone.quarantined,true,'andere instantie');assert.throws(()=>clone.acquire('x'),/quarantaine/);assert.throws(()=>clone.verify('x',1,'f'),FencedError);
    clone.confirmAuthoritative();assert.equal(clone.quarantined,false);assert.equal(clone.get('x').epoch,2,'epoch verhoogd bij bevestiging');clone.close();
    now-=3600000;const back=new Ownership(file,{instanceId:'vm-B',clock:()=>now});assert.equal(back.quarantined,true,'klok terug');back.close();
  }finally{clean(dir);}
});

test('supervisor: start, hartslag, pauzeren, hervatten',async()=>{
  const r=rig();
  try{
    r.sup.register(validateManifest(M.demoOnline).manifest);r.sup.start('demo-online');
    assert.ok(await until(()=>r.sup.status('demo-online').state==='online'),'online na hartslag');
    r.sup.pause('demo-online');assert.ok(await until(()=>r.sup.status('demo-online').state==='paused'));
    r.sup.resume('demo-online');assert.ok(await until(()=>r.sup.status('demo-online').state==='online'));
  }finally{await r.done();}
});

test('supervisor: een crashlus wordt na N herstarts gestopt en zichtbaar geblokkeerd',async()=>{
  const r=rig({sup:{maxCrashes:2,baseDelayMs:10}});
  try{
    r.sup.register(validateManifest(M.demoCrash).manifest);r.sup.start('demo-crash');
    assert.ok(await until(()=>r.sup.status('demo-crash').state==='blocked',8000),'geblokkeerd');
    assert.match(r.sup.status('demo-crash').blockedReason,/crashlus/);
    const epoch=r.own.get('demo-crash').epoch;await wait(150);assert.equal(r.own.get('demo-crash').epoch,epoch,'geen verdere herstarts');
  }finally{await r.done();}
});

test('supervisor: in quarantaine start geen enkele agent (fail-closed)',async()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'o.db');new Ownership(file,{instanceId:'vm-A'}).close();
    const own=new Ownership(file,{instanceId:'vm-OTHER'}),log=new CentralLog(path.join(dir,'l.jsonl')),sup=new Supervisor({ownership:own,log,root});
    sup.register(validateManifest(M.demoOnline).manifest);sup.start('demo-online');
    assert.equal(sup.agents.get('demo-online').child,null);assert.equal(sup.status('demo-online').state,'blocked');assert.match(sup.status('demo-online').blockedReason,/quarantaine/);
    own.close();
  }finally{clean(dir);}
});

test('statusonderscheiding: zeven toestanden en productie-agents zonder gates zijn nooit online',()=>{
  const g=(o={})=>({review:'passed',consent:'granted',fieldValidation:'passed',...o});
  const cases=[[{blocked:'x',gates:g(),source:'live',healthState:'healthy'},'blocked'],[{paused:true,gates:g(),source:'live',healthState:'healthy'},'paused'],
    [{gates:g({review:'pending'}),source:'live',healthState:'healthy'},'awaiting_review'],[{gates:g({consent:'pending'}),source:'live',healthState:'healthy'},'awaiting_consent'],
    [{gates:g({fieldValidation:'pending'}),source:'live',healthState:'healthy'},'awaiting_field_validation'],[{gates:g(),source:'live',healthState:'healthy'},'online'],
    [{gates:g(),source:'live',healthState:'offline'},'offline'],[{gates:g({review:'pending'}),source:'fixture',healthState:'healthy'},'online'],[{gates:g({review:'pending'}),source:'fixture',gatesDeclared:true,healthState:'healthy'},'awaiting_review']];
  for(const [input,expected] of cases)assert.equal(resolveState(input),expected,JSON.stringify(input));
  assert.equal(STATES.length,7);
});

test('configuratie: schema, onbekende velden, geheimen geweigerd, versies bewaard',()=>{
  const schema={intervalMinutes:{type:'integer',min:5,max:1440,default:15},paused:{type:'boolean',default:false},mode:{type:'enum',values:['a','b'],default:'a'}};
  assert.equal(validateConfig(schema,{intervalMinutes:30}).ok,true);
  for(const bad of [{intervalMinutes:1},{intervalMinutes:'x'},{onbekend:1},{ha_token:'geheim'},{mode:'z'},null])assert.equal(validateConfig(schema,bad).ok,false,JSON.stringify(bad));
  const s=new ConfigStore();s.set('x',schema,{intervalMinutes:10});s.set('x',schema,{intervalMinutes:20});assert.equal(s.history('x').length,2);assert.equal(s.current('x').config.intervalMinutes,20);
  assert.equal(s.set('x',schema,{intervalMinutes:0}).ok,false);assert.equal(s.history('x').length,2,'ongeldige wijziging laat de vorige versie staan');
});

test('centrale logging: geheimen worden verwijderd en alleen eenvoudige velden bewaard',()=>{
  const dir=temp();
  try{
    const log=new CentralLog(path.join(dir,'p.jsonl'));
    const line=log.write('error','a','mislukt met Bearer abcdefghijklmnop en ghp_'+'A'.repeat(30),{token:'password=supersecret1',nested:{x:1}});
    assert.doesNotMatch(JSON.stringify(line),/abcdefghijklmnop|ghp_A|supersecret1/);assert.equal(line.nested,undefined);
    assert.doesNotMatch(fs.readFileSync(path.join(dir,'p.jsonl'),'utf8'),/abcdefghijklmnop|supersecret1/);
  }finally{clean(dir);}
});

test('back-up: consistent, zonder geheimen, verifieerbaar in een lege map, overschrijft nooit',()=>{
  const dir=temp();
  try{
    const data=path.join(dir,'data');fs.mkdirSync(path.join(data,'energy'),{recursive:true});fs.mkdirSync(path.join(data,'secrets'));
    fs.writeFileSync(path.join(data,'energy','agent-state.json'),JSON.stringify({schema:1,agent:{}}));
    fs.writeFileSync(path.join(data,'secrets','ha_token'),'GEHEIM-TOKEN-123456');fs.writeFileSync(path.join(data,'energy','runtime-config.json'),'{"x":1}');fs.writeFileSync(path.join(data,'tls.pem'),'KEY');
    const {DatabaseSync}=require('node:sqlite');const dbFile=path.join(dir,'platform.db');const db=new DatabaseSync(dbFile);db.exec('CREATE TABLE t(a); INSERT INTO t VALUES (1),(2)');db.close();
    assert.throws(()=>createBackup({dataDir:data,sqliteFiles:[dbFile],target:path.join(dir,'b.tar'),instanceId:'vm-A'}),/Versleuteling vereist/);
    const out=createBackup({dataDir:data,sqliteFiles:[dbFile],target:path.join(dir,'b.tar'),instanceId:'vm-A',unencrypted:true,coreVersions:{energy:'1.0.0'}});
    assert.equal(out.files,2);
    const r=verifyBackup({archive:path.join(dir,'b.tar'),into:path.join(dir,'restore')});
    assert.equal(r.ok,true,r.problems.join());assert.equal(r.restoredInQuarantine,true);
    const all=fs.readdirSync(path.join(dir,'restore'),{recursive:true}).join('\n');
    assert.doesNotMatch(all,/ha_token|tls\.pem|runtime-config/,'geen geheimen in de back-up');
    assert.throws(()=>verifyBackup({archive:path.join(dir,'b.tar'),into:path.join(dir,'restore')}),/niet leeg/);
    // Een gewijzigd bestand wordt ontdekt.
    fs.writeFileSync(path.join(dir,'restore','data','energy','agent-state.json'),'{}');
    const again=temp();try{ // nieuwe uitpak + handmatige beschadiging
      const bad=path.join(again,'r');verifyBackup({archive:path.join(dir,'b.tar'),into:bad});fs.writeFileSync(path.join(bad,'data','energy','agent-state.json'),'{}');
      const {createHash}=require('node:crypto');const m=JSON.parse(fs.readFileSync(path.join(bad,'manifest.json')));
      assert.notEqual(m.files.find(f=>f.path.endsWith('agent-state.json')).sha256,createHash('sha256').update('{}').digest('hex'));
    }finally{clean(again);}
  }finally{clean(dir);}
});

async function call(port,method,url,{headers={},body}={}){
  return new Promise((resolve,reject)=>{
    const req=http.request({port,host:'127.0.0.1',method,path:url,headers:{...headers,...(body?{'content-type':'application/json'}:{})}},res=>{let t='';res.on('data',d=>t+=d);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:t}));});
    req.on('error',reject);if(body)req.write(JSON.stringify(body));req.end();
  });
}
test('API: standaard dicht (401), kijker kan niet wijzigen, CSRF en herbevestiging vereist, geen pad buiten de map',async()=>{
  const r=rig();
  try{
    r.sup.register(validateManifest(M.demoOnline).manifest);r.sup.register(validateManifest(M.demoReview).manifest);
    const csrf='tok';let who=null;
    const closed=createApi({supervisor:r.sup,log:r.log});
    const open=createApi({supervisor:r.sup,log:r.log,auth:req=>req.headers['x-role']?{role:req.headers['x-role'],csrf,reconfirmedAt:req.headers['x-fresh']?Date.now():undefined}:null});
    await new Promise(res=>closed.listen(0,'127.0.0.1',res));await new Promise(res=>open.listen(0,'127.0.0.1',res));
    const pc=closed.address().port,po=open.address().port;
    assert.equal((await call(pc,'GET','/api/v1/agents')).status,401,'zonder auth fail-closed');
    const list=JSON.parse((await call(po,'GET','/api/v1/agents',{headers:{'x-role':'kijker'}})).body);
    assert.equal(list.system.dataSource,'fixture');assert.equal(list.agents.find(a=>a.agentId==='demo-review').state,'awaiting_review');
    assert.equal((await call(po,'GET','/api/v1/logs',{headers:{'x-role':'kijker'}})).status,403,'kijker ziet geen logs');
    const post=(h,b)=>call(po,'POST','/api/v1/agents/demo-online/pause',{headers:h,body:b||{}});
    assert.equal((await post({'x-role':'kijker','x-csrf':csrf})).status,403,'kijker kan niet muteren');
    assert.equal((await post({'x-role':'eigenaar'})).status,403,'zonder CSRF');
    assert.equal((await post({'x-role':'eigenaar','x-csrf':csrf})).status,403,'zonder herbevestiging');
    assert.equal((await post({'x-role':'eigenaar','x-csrf':csrf,'x-fresh':'1',origin:'http://evil.example'})).status,403,'vreemde herkomst');
    assert.equal((await post({'x-role':'eigenaar','x-csrf':csrf,'x-fresh':'1'})).status,200);
    assert.equal(r.sup.status('demo-online').state,'paused');
    assert.equal((await call(po,'GET','/..%2f..%2fpackage.json')).status,404);assert.equal((await call(po,'GET','/index.html')).headers['x-content-type-options'],'nosniff');
    closed.close();open.close();
  }finally{await r.done();}
});

test('een live-agent zonder doorstane review wordt nooit als online getoond, ook niet met een gezonde hartslag',async()=>{
  const r=rig();
  try{
    r.sup.register(validateManifest(M.liveUnreviewed).manifest);r.sup.start('live-unreviewed');
    assert.ok(await until(()=>r.sup.agents.get('live-unreviewed').heartbeat!==null));
    assert.equal(r.sup.status('live-unreviewed').state,'awaiting_review');assert.equal(r.sup.status('live-unreviewed').health.state,'healthy');
  }finally{await r.done();}
});
