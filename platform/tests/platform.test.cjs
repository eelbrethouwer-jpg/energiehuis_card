'use strict';
// RC1-tests van het Agent Platform. Alleen FICTIEVE agents en testdata; geen productieconnectors.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {validateManifest}=require('../runtime/manifest.cjs');
const {Ownership,FencedError,MARKER}=require('../runtime/ownership.cjs');
const {GateStore}=require('../runtime/gates.cjs');
const {Supervisor,resolveState,STATES}=require('../runtime/supervisor.cjs');
const {validateConfig,ConfigStore}=require('../runtime/config.cjs');
const {CentralLog}=require('../runtime/logs.cjs');
const {createBackup,verifyBackup,inspectArchive}=require('../runtime/backup.cjs');
const {judge,allowWsCommand,createProxy,sha:sha256,validateClients,filterStates}=require('../connectors/ha-read-proxy.cjs');
const {accept}=require('../connectors/ws-lite.cjs');
const {createApi}=require('../api/server.cjs');
const M=require('../fixtures/manifests.cjs');
const root=path.resolve(__dirname,'..');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'plat-'));
const clean=d=>fs.rmSync(d,{recursive:true,force:true,maxRetries:5,retryDelay:100});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=5000)=>{const end=Date.now()+ms;while(Date.now()<end){if(f())return true;await wait(25);}return false;};
const rig=(over={})=>{
  const dir=temp(),own=new Ownership(path.join(dir,'own.db'),{fixtureMode:true,instanceId:'vm-A',dataDir:dir,...over.own});
  const log=new CentralLog(path.join(dir,'log','platform.jsonl'));
  const gates=new GateStore(own.db);
  const spawns=[];const spy=(...a)=>{spawns.push(a[0]);return require('node:child_process').fork(...a);};
  const sup=new Supervisor({ownership:own,gates,log,root,baseDelayMs:20,allowFixtures:true,gateCheckMs:50,spawn:spy,...over.sup});
  return {dir,own,log,sup,gates,spawns,async done(){await sup.stopAll();sup.shutdown();own.close();clean(dir);}};
};
const grantAll=(r,id,commit)=>{const a=r.sup.agents.get(id);const art=r.sup.artifactOf(a);for(const g of ['review','consent','fieldValidation'])r.gates.grant(id,commit,g,'eigenaar',art);return art;};
const live=(extra={})=>validateManifest({...M.demoOnline,id:'live-x',name:'Live X',source:'live',...extra}).manifest;

test('manifest: geldig, ongeldig en geblokkeerde effecten',()=>{
  assert.equal(validateManifest(M.demoOnline).ok,true);
  const bad=[[{...M.demoOnline,effects:['physical']},/geblokkeerd/],[{...M.demoOnline,effects:['code_execution']},/alleen voor quality/],[{...M.demoOnline,coreVersion:'^1.0.0'},/exacte versie/],
    [{...M.demoOnline,entry:'../x.cjs'},/entry/],[{...M.demoOnline,level:5},/level/],[{...M.demoOnline,extra:1},/onbekend veld/],[{...M.demoOnline,schedule:{intervalSec:5}},/intervalSec/],[{...M.demoOnline,id:'Bad Id'},/id/]];
  for(const [m,re] of bad){const r=validateManifest(m);assert.equal(r.ok,false);assert.match(r.errors.join(),re);}
});

test('PLATFORM-10 eigenaarschap: eerste claim, herstart en overdracht zijn gescheiden; overdracht vraagt checkpoint en bewezen gestopt proces',()=>{
  const {own,done}=rig();
  try{
    const a=own.claim('x');assert.equal(a.epoch,1);assert.equal(own.verify('x',a.epoch,a.fence),true);
    assert.throws(()=>own.claim('x'),/al een eigenaar/);
    const b=own.restart('x');assert.equal(b.epoch,2);assert.throws(()=>own.verify('x',a.epoch,a.fence),FencedError);assert.throws(()=>own.verify('x',b.epoch,'verkeerd'),FencedError);
    own.beginHandover('x');assert.throws(()=>own.verify('x',b.epoch,b.fence),/niet platform-eigen/);assert.throws(()=>own.restart('x'),FencedError);
    const cp='a'.repeat(64);
    assert.throws(()=>own.completeHandover('x','external:ha-app',{checkpointSha256:cp,agentStopped:true}),/bevestiging/);
    assert.throws(()=>own.completeHandover('x','external:ha-app',{ownerConfirmed:true,agentStopped:true}),/checkpoint/);
    assert.throws(()=>own.completeHandover('x','external:ha-app',{ownerConfirmed:true,checkpointSha256:'kort',agentStopped:true}),/checkpoint/);
    assert.throws(()=>own.completeHandover('x','external:ha-app',{ownerConfirmed:true,checkpointSha256:cp}),/gestopt/,'zonder bewijs van een gestopt proces');
    assert.throws(()=>own.completeHandover('x','external:ha-app',{ownerConfirmed:true,checkpointSha256:cp,agentStopped:'ja'}),/gestopt/);
    const ext=own.completeHandover('x','external:ha-app',{ownerConfirmed:true,checkpointSha256:cp,agentStopped:true});assert.equal(ext.epoch,3);
    assert.throws(()=>own.restart('x'),FencedError);
  }finally{done();}
});

test('PLATFORM-10 supervisor.handover stopt het proces eerst en bewijst dat; een draaiend proces blokkeert niets stilzwijgend',async()=>{
  const r=rig();
  try{
    r.sup.register(validateManifest(M.demoOnline).manifest);r.sup.start('demo-online');
    assert.ok(await until(()=>r.sup.status('demo-online').state==='online'));
    const before=r.own.get('demo-online').epoch;
    await assert.rejects(r.sup.handover('demo-online','external:ha-app',{ownerConfirmed:true,checkpointSha256:'zz'}),/checkpoint/);
    assert.equal(r.own.get('demo-online').state,'owned','mislukte overdracht draait terug');assert.equal(r.sup.agents.get('demo-online').child,null,'proces is wel gestopt');
    r.sup.agents.get('demo-online').paused=false;
    const out=await r.sup.handover('demo-online','external:ha-app',{ownerConfirmed:true,checkpointSha256:'b'.repeat(64)});
    assert.equal(out.epoch>before,true);assert.equal(r.sup.agents.get('demo-online').child,null);
  }finally{await r.done();}
});

test('PLATFORM-10 twee supervisors op hetzelfde register: de tweede weigert (exclusieve proceslock)',()=>{
  const dir=temp();
  try{
    const first=new Ownership(path.join(dir,'o.db'),{fixtureMode:true,instanceId:'vm-A'});
    assert.throws(()=>new Ownership(path.join(dir,'o.db'),{fixtureMode:true,instanceId:'vm-A'}),e=>e.code==='ELOCKED');
    first.close();const again=new Ownership(path.join(dir,'o.db'),{fixtureMode:true,instanceId:'vm-A'});again.close();
  }finally{clean(dir);}
});

test('PLATFORM-10 kloon, klok terug, herstelmarkering en verouderde snapshot geven quarantaine; per-agent epoch en één lopende runtime',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'o.db'),witness=path.join(dir,'witness','w.json');let now=1_000_000_000_000;
    const first=new Ownership(file,{fixtureMode:true,instanceId:'vm-A',clock:()=>now,witnessFile:witness});first.claim('x');first.restart('x');first.close();
    const clone=new Ownership(file,{fixtureMode:true,instanceId:'vm-B',clock:()=>now,witnessFile:witness});assert.ok(clone.reasons.includes('instance'));assert.throws(()=>clone.claim('y'),/quarantaine/);
    clone.confirmAuthoritative({by:'eigenaar'});assert.equal(clone.quarantined,false);assert.equal(clone.get('x').epoch,3);assert.throws(()=>clone.verify('x',3,'oude-fence'),FencedError);clone.close();
    now-=3600000;const back=new Ownership(file,{fixtureMode:true,instanceId:'vm-B',clock:()=>now,witnessFile:witness});assert.ok(back.reasons.includes('clock'));back.close();now+=3600000;
    // Terugzet van ÉÉN agent terwijl een andere agent een hogere epoch heeft (globale max zou dit missen).
    const live1=new Ownership(file,{fixtureMode:true,instanceId:'vm-B',clock:()=>now,witnessFile:witness});live1.confirmAuthoritative({by:'eigenaar'});
    live1.claim('y');for(let i=0;i<6;i++)live1.restart('y');        // y: epoch 7, x blijft laag
    const snap=path.join(dir,'snap.db');live1.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');fs.copyFileSync(file,snap);live1.restart('x');live1.restart('x');live1.restart('x');live1.close();   // x gaat verder: witness x > snap x
    const bad=new Ownership(snap,{fixtureMode:true,instanceId:'vm-B',clock:()=>now,witnessFile:witness});
    assert.ok(bad.reasons.includes('witness-epoch'),'per-agent epoch: x loopt achter, ook al is y hoger dan elk witness-epoch van x: '+bad.reasons);bad.close();
    // Identieke instanceId + nieuwere klok + geen enkele agent achter: alleen runId/lease kan een tweede runtime zien.
    const a1=new Ownership(file,{fixtureMode:true,instanceId:'vm-B',clock:()=>now,witnessFile:witness});
    const copy=path.join(dir,'copy.db');a1.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');fs.copyFileSync(file,copy);
    const a2=new Ownership(copy,{fixtureMode:true,instanceId:'vm-B',clock:()=>now+1000,witnessFile:witness});   // kloon start en neemt de lease
    a1.check();assert.ok(a1.reasons.includes('witness-other-runtime'),'de eerste runtime ziet dat een tweede de lease nam: '+a1.reasons);assert.throws(()=>a1.restart('x'),/quarantaine/);
    a2.close();a1.close();
    // Verlies van de getuige TIJDENS het draaien.
    const live2=new Ownership(file,{fixtureMode:true,instanceId:'vm-B',clock:()=>now,witnessFile:witness});live2.confirmAuthoritative({by:'eigenaar'});
    fs.rmSync(path.dirname(witness),{recursive:true});live2.check();assert.ok(live2.reasons.includes('witness-lost'));assert.throws(()=>live2.restart('x'),/quarantaine/);live2.close();
    // Zonder externe getuige blijft de snapshotscenario ongedetecteerd: gedocumenteerd restrisico.
    const blind=new Ownership(snap,{fixtureMode:true,instanceId:'vm-B',clock:()=>now});assert.equal(blind.quarantined,false,'zonder getuige geen detectie (restrisico)');blind.close();
  }finally{clean(dir);}
});

test('PLATFORM-10/11 een Ownership zonder dataDir weigert (geen onherkenbaar herstel); live vereist externe getuige',()=>{
  const dir=temp();
  try{
    assert.throws(()=>new Ownership(path.join(dir,'x.db'),{instanceId:'a'}),/dataDir is verplicht/);
    const ok=new Ownership(path.join(dir,'y.db'),{instanceId:'a',dataDir:dir});ok.close();
  }finally{clean(dir);}
});

test('PLATFORM-09/15 een live-agent start alleen met allowLive, externe getuige en vrijgave voor commit én artifact; revoke stopt het draaiende proces',async()=>{
  const r=rig({own:{witnessFile:null},sup:{allowLive:false}});
  try{
    const C='a'.repeat(40);r.sup.register(live({commit:C}));
    r.sup.start('live-x');assert.equal(r.spawns.length,0,'RC is fixture-only: live geweigerd');
    r.sup.allowLive=true;r.sup.start('live-x');assert.equal(r.spawns.length,0,'geen externe getuige: geweigerd');
  }finally{await r.done();}
  const dir=temp(),wit=path.join(dir,'w','w.json'),r2=rig({own:{witnessFile:wit},sup:{allowLive:true}});
  try{
    const C='a'.repeat(40);r2.sup.register(live({commit:C}));
    r2.sup.start('live-x');r2.sup.resume('live-x');assert.equal(r2.spawns.length,0);assert.equal(r2.sup.status('live-x').state,'awaiting_review');
    const art=r2.sup.artifactOf(r2.sup.agents.get('live-x'));
    for(const g of ['review','consent','fieldValidation'])r2.gates.grant('live-x','b'.repeat(40),g,'eigenaar',art);          // andere commit
    r2.sup.start('live-x');assert.equal(r2.spawns.length,0,'andere commit telt niet');
    for(const g of ['review','consent','fieldValidation'])r2.gates.grant('live-x',C,g,'eigenaar','f'.repeat(64));            // ander artifact
    r2.sup.start('live-x');assert.equal(r2.spawns.length,0,'ander artifact telt niet');
    r2.gates.grant('live-x',C,'review','eigenaar',art);r2.gates.grant('live-x',C,'consent','eigenaar',art);r2.sup.start('live-x');assert.equal(r2.spawns.length,0,'gedeeltelijk telt niet');assert.equal(r2.sup.status('live-x').state,'awaiting_field_validation');
    r2.gates.grant('live-x',C,'fieldValidation','eigenaar',art);r2.sup.start('live-x');assert.equal(r2.spawns.length,1);
    assert.ok(await until(()=>r2.sup.status('live-x').state==='online'));
    // PLATFORM-15: intrekken terwijl het proces draait → het proces wordt gestopt en blijft geblokkeerd.
    r2.gates.revoke('live-x',C,'consent');
    assert.ok(await until(()=>r2.sup.agents.get('live-x').child===null,4000),'draaiend proces gestopt na intrekken');
    assert.match(r2.sup.agents.get('live-x').blocked,/vrijgave ingetrokken/);
    r2.sup.resume('live-x');assert.equal(r2.spawns.length,1,'hervatten start niet zonder vrijgave');
  }finally{await r2.done();clean(dir);}
});

test('PLATFORM-15 een gewijzigd artifact (bestand na de vrijgave aangepast) wordt niet gestart',async()=>{
  const dir=temp(),wit=path.join(dir,'w','w.json'),agentDir=path.join(dir,'agents');fs.mkdirSync(agentDir);
  fs.writeFileSync(path.join(agentDir,'a.cjs'),"process.send&&process.send({type:'heartbeat'});setInterval(()=>process.send({type:'heartbeat'}),100);");
  const r=rig({own:{witnessFile:wit},sup:{allowLive:true,root:dir}});
  try{
    const C='c'.repeat(40);r.sup.register(validateManifest({...M.demoOnline,id:'live-art',source:'live',commit:C,entry:'agents/a.cjs'}).manifest);
    const art=grantAll(r,'live-art',C);r.sup.start('live-art');assert.equal(r.spawns.length,1);assert.ok(await until(()=>r.sup.status('live-art').state==='online'));
    await r.sup.stopAll();
    fs.appendFileSync(path.join(agentDir,'a.cjs'),'\n//gemanipuleerd');
    r.sup.agents.get('live-art').paused=false;r.sup.agents.get('live-art').stopRequested=false;r.sup.start('live-art');
    assert.equal(r.spawns.length,1,'gewijzigd artifact: geen nieuwe start');assert.notEqual(r.sup.artifactOf(r.sup.agents.get('live-art')),art);
  }finally{await r.done();clean(dir);}
});

test('PLATFORM-15 quarantaine tijdens het draaien (getuige verloren) stopt alle agents',async()=>{
  const dir=temp(),wit=path.join(dir,'w','w.json'),r=rig({own:{witnessFile:wit}});
  try{
    r.sup.register(validateManifest(M.demoOnline).manifest);r.sup.start('demo-online');assert.ok(await until(()=>r.sup.status('demo-online').state==='online'));
    fs.rmSync(path.dirname(wit),{recursive:true});
    assert.ok(await until(()=>r.sup.agents.get('demo-online').child===null,4000),'agent gestopt');assert.match(r.sup.agents.get('demo-online').blocked,/quarantaine/);
  }finally{await r.done();clean(dir);}
});

test('PLATFORM-09 een manifest kan zijn eigen vrijgave niet bepalen en live vraagt een volledige commit',()=>{
  assert.match(validateManifest({...M.demoOnline,gates:{review:'passed',consent:'granted',fieldValidation:'passed'}}).errors.join(),/onbekend veld: gates/);
  assert.match(validateManifest({...M.demoOnline,source:'live',commit:'abc'}).errors.join(),/commit/);
  assert.match(validateManifest({...M.demoOnline,source:'live',commit:undefined}).errors.join(),/commit/);
});

test('PLATFORM-09 fixture-agents starten niet op een productiesupervisor (allowFixtures uit)',()=>{
  const r=rig({sup:{allowFixtures:false}});
  try{r.sup.register(validateManifest(M.demoOnline).manifest);r.sup.start('demo-online');assert.equal(r.spawns.length,0);}finally{r.done();}
});

test('PLATFORM-16 een ongeauthenticeerde of foute agentaanvraag heeft nooit effect op een agent; alleen een geldige eigen fence schrijft of stopt',async()=>{
  const r=rig();let api=null;
  try{
    r.sup.register(validateManifest(M.demoOnline).manifest);r.sup.register(validateManifest(M.demoCrash).manifest);r.sup.start('demo-online');
    assert.ok(await until(()=>r.sup.status('demo-online').state==='online'));
    const id=r.sup.agents.get('demo-online').identity;
    api=createApi({supervisor:r.sup,log:r.log});await new Promise(res=>api.listen(0,'127.0.0.1',res));const port=api.address().port;
    const hdr=(over={})=>({'x-agent-id':'demo-online','x-agent-epoch':String(id.epoch),'x-agent-fence':id.fence,...over});
    const post=(path_,h,body={message:'x'})=>call(port,'POST',path_,{headers:h,body});
    assert.equal((await post('/agent/v1/report',hdr())).status,200);
    const bad=[hdr({'x-agent-fence':'0'.repeat(64)}),hdr({'x-agent-fence':'kort'}),hdr({'x-agent-epoch':'99'}),hdr({'x-agent-epoch':'x'}),hdr({'x-agent-id':'onbekend'}),hdr({'x-agent-id':'Demo Online;'}),hdr({'x-agent-id':'demo-crash'}),{}];
    for(const h of bad)for(const path_ of ['/agent/v1/report','/agent/v1/stop']){const res=await post(path_,h);assert.equal(res.status,403,JSON.stringify(h)+' '+path_);}
    assert.ok(r.sup.agents.get('demo-online').child!==null,'een foute aanvraag heeft de agent NIET gestopt');assert.equal(r.sup.agents.get('demo-online').blocked,null,'en niet geblokkeerd');
    assert.equal((await post('/agent/v1/stop',hdr())).status,200);assert.ok(await until(()=>r.sup.agents.get('demo-online').child===null,5000),'alleen de eigen, geldige fence kan zelf stoppen');
  }finally{try{api&&api.close();}catch{}await r.done();}
});

test('PLATFORM-16 TOCTOU: een vrijgave die tijdens het lezen van de body wordt ingetrokken, voorkomt de write',async()=>{
  const dir=temp(),wit=path.join(dir,'w','w.json'),r=rig({own:{witnessFile:wit},sup:{allowLive:true}});let api=null;
  try{
    const C='d'.repeat(40);r.sup.register(live({commit:C}));grantAll(r,'live-x',C);r.sup.start('live-x');assert.ok(await until(()=>r.sup.status('live-x').state==='online'));
    const id=r.sup.agents.get('live-x').identity;
    api=createApi({supervisor:r.sup,log:r.log});await new Promise(res=>api.listen(0,'127.0.0.1',res));const port=api.address().port;
    // Trage body: headers eerst, de body pas nadat de vrijgave is ingetrokken.
    const result=await new Promise((resolve,reject)=>{
      const req=http.request({port,host:'127.0.0.1',method:'POST',path:'/agent/v1/report',headers:{'content-type':'application/json','x-agent-id':'live-x','x-agent-epoch':String(id.epoch),'x-agent-fence':id.fence,'content-length':'20'}},res=>{let t='';res.on('data',d=>t+=d);res.on('end',()=>resolve({status:res.statusCode,body:t}));});
      req.on('error',reject);req.write('{"message":');
      setTimeout(()=>{r.gates.revoke('live-x',C,'review');req.end('"toctou"}');},150);
    });
    assert.equal(result.status,403,'write geweigerd na intrekken: '+result.body);
    assert.doesNotMatch(r.log.recent(50).map(l=>l.message).join('\n'),/toctou/,'er is niets geschreven');
  }finally{try{api&&api.close();}catch{}await r.done();clean(dir);}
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
    const file=path.join(dir,'o.db');new Ownership(file,{fixtureMode:true,instanceId:'vm-A'}).close();
    const own=new Ownership(file,{fixtureMode:true,instanceId:'vm-OTHER'}),log=new CentralLog(path.join(dir,'l.jsonl')),spawns=[];
    const sup=new Supervisor({ownership:own,gates:new GateStore(own.db),log,root,allowFixtures:true,spawn:(...a)=>{spawns.push(a);throw Error('mag niet');}});
    sup.register(validateManifest(M.demoOnline).manifest);sup.start('demo-online');
    assert.equal(spawns.length,0);assert.equal(sup.status('demo-online').state,'blocked');assert.match(sup.status('demo-online').blockedReason,/quarantaine/);
    own.close();
  }finally{clean(dir);}
});

test('statusonderscheiding: zeven toestanden; vrijgave-eis maakt een agent nooit online',()=>{
  const g=(o={})=>({review:'passed',consent:'granted',fieldValidation:'passed',...o});
  const cases=[[{blocked:'x',gates:g(),gatesRequired:true,healthState:'healthy'},'blocked'],[{paused:true,gates:g(),gatesRequired:true,healthState:'healthy'},'paused'],
    [{gates:g({review:'pending'}),gatesRequired:true,healthState:'healthy'},'awaiting_review'],[{gates:g({consent:'pending'}),gatesRequired:true,healthState:'healthy'},'awaiting_consent'],
    [{gates:g({fieldValidation:'pending'}),gatesRequired:true,healthState:'healthy'},'awaiting_field_validation'],[{gates:g(),gatesRequired:true,healthState:'healthy'},'online'],
    [{gates:g(),gatesRequired:true,healthState:'offline'},'offline'],[{gates:g({review:'pending'}),gatesRequired:false,healthState:'healthy'},'online']];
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

async function call(port,method,url,{headers={},body}={}){
  return new Promise((resolve,reject)=>{
    const req=http.request({port,host:'127.0.0.1',method,path:url,headers:{...headers,...(body?{'content-type':'application/json'}:{})}},res=>{let t='';res.on('data',d=>t+=d);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:t}));});
    req.on('error',reject);if(body)req.write(JSON.stringify(body));req.end();
  });
}
test('API: standaard dicht (401), kijker kan niet wijzigen, CSRF en herbevestiging vereist, geen pad buiten de map',async()=>{
  const r=rig();let closed=null,open=null;
  try{
    r.sup.register(validateManifest(M.demoOnline).manifest);r.sup.register(validateManifest(M.demoReview).manifest);r.gates.require('demo-review');
    const csrf='t'.repeat(32);
    closed=createApi({supervisor:r.sup,log:r.log});
    open=createApi({supervisor:r.sup,log:r.log,auth:req=>req.headers['x-role']?{role:req.headers['x-role'],csrf,reconfirmedAt:req.headers['x-fresh']?Date.now():undefined}:null});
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
  }finally{try{closed.close();open.close();}catch{}await r.done();}
});


const bkRig=()=>{
  const dir=temp(),data=path.join(dir,'data');fs.mkdirSync(path.join(data,'energy'),{recursive:true});fs.mkdirSync(path.join(data,'secrets'),{recursive:true});
  fs.writeFileSync(path.join(data,'energy','agent-state.json'),JSON.stringify({schema:1,agent:{}}));fs.writeFileSync(path.join(data,'energy','audit.jsonl'),'{"a":1}\n');
  fs.writeFileSync(path.join(data,'energy','runtime-config.json'),'{"x":1}');fs.writeFileSync(path.join(data,'energy','notes.txt'),'geen toegestane extensie');fs.writeFileSync(path.join(data,'energy','state.db'),'ruwe sqlite');
  fs.writeFileSync(path.join(data,'secrets','ha_token'),'GEHEIM-TOKEN-123456');fs.mkdirSync(path.join(data,'other'));fs.writeFileSync(path.join(data,'other','x.json'),'{}');
  const {DatabaseSync}=require('node:sqlite');const dbFile=path.join(dir,'platform.db');const db=new DatabaseSync(dbFile);db.exec('PRAGMA journal_mode=WAL; CREATE TABLE t(a); INSERT INTO t VALUES (1),(2)');db.close();
  return {dir,data,dbFile};
};
const base=r=>({dataDir:r.data,agents:['energy'],sqliteFiles:[r.dbFile],target:path.join(r.dir,'b.tar'),instanceId:'vm-A',unencrypted:true,quiesce:async()=>()=>{}});
const AGE=process.env.AGE_BIN&&fs.existsSync(process.env.AGE_BIN)?path.dirname(process.env.AGE_BIN):null;

test('PLATFORM-13 back-up: quiesce verplicht, allowlist, geen geheimen, geen ruwe sqlite, geen symlinks',async()=>{
  const r=bkRig();
  try{
    await assert.rejects(createBackup({...base(r),quiesce:undefined}),/quiesce/);
    await assert.rejects(createBackup({...base(r),unencrypted:false}),/Versleuteling vereist/);
    await assert.rejects(createBackup({...base(r),agents:['../x']}),/allowlist/);
    let released=0;const out=await createBackup({...base(r),quiesce:async()=>()=>{released++;}});assert.equal(released,1,'onderhoudsmodus weer opgeheven');
    const v=verifyBackup({archive:path.join(r.dir,'b.tar'),into:path.join(r.dir,'restore')});assert.equal(v.ok,true,v.problems.join());
    const all=fs.readdirSync(path.join(r.dir,'restore'),{recursive:true}).map(String).join('\n');
    assert.doesNotMatch(all,/ha_token|runtime-config|notes\.txt|state\.db|other/);assert.match(all,/agent-state\.json/);assert.match(all,/audit\.jsonl/);assert.match(all,/sqlite[\\/]platform\.db/);
    fs.symlinkSync('/etc/hostname',path.join(r.data,'energy','link.json'));
    await assert.rejects(createBackup({...base(r),target:path.join(r.dir,'c.tar')}),/Symlink/);
    assert.equal(fs.existsSync(path.join(r.dir,'c.tar')),false);
    fs.rmSync(path.join(r.data,'energy','link.json'));
    await assert.rejects(createBackup({...base(r),target:path.join(r.dir,'d.tar'),limits:{maxFiles:1}}),/Te veel/);
    await assert.rejects(createBackup({...base(r),target:path.join(r.dir,'e.tar'),limits:{maxFileBytes:3}}),/te groot/);
  }finally{clean(r.dir);}
});

test('PLATFORM-13 back-up is globaal consistent: een bestand dat tijdens de back-up vergrendeld is wordt niet half gekopieerd',async()=>{
  const r=bkRig();
  try{
    const {acquire}=require('../../agent/core/lock.cjs');
    const held=acquire(path.join(r.data,'energy','agent-state.json')+'.txn');
    await assert.rejects(createBackup(base(r)),/ELOCKED|bezet|lock/i,'een actieve schrijver blokkeert de back-up i.p.v. een half bestand te kopiëren');
    held.release();assert.ok((await createBackup(base(r))).files>=3);
  }finally{clean(r.dir);}
});

test('PLATFORM-13 herstel: manipulatie, linkarchief, pad-ontsnapping, extra bestanden en onbekend schema worden geweigerd vóór of na uitpakken',async()=>{
  const r=bkRig();
  try{
    await createBackup(base(r));
    const unpack=(name)=>{const d=path.join(r.dir,name);fs.mkdirSync(d);require('node:child_process').spawnSync('tar',['-xf',path.join(r.dir,'b.tar'),'-C',d]);return d;};
    const repack=(d,name)=>{require('node:child_process').spawnSync('tar',['-cf',path.join(r.dir,name),'-C',d,'.']);return path.join(r.dir,name);};
    // gewijzigd bestand
    let d=unpack('t1');fs.writeFileSync(path.join(d,'data','energy','agent-state.json'),'{"gewijzigd":true}');
    let v=verifyBackup({archive:repack(d,'t1.tar'),into:path.join(r.dir,'o1')});assert.equal(v.ok,false);assert.match(v.problems.join(),/hash klopt niet/);
    // extra bestand dat niet in het manifest staat
    d=unpack('t2');fs.writeFileSync(path.join(d,'data','energy','extra.json'),'{}');v=verifyBackup({archive:repack(d,'t2.tar'),into:path.join(r.dir,'o2')});assert.match(v.problems.join(),/niet in manifest/);
    // symlink in het archief: geweigerd VÓÓR uitpakken (er komt niets in de doelmap)
    d=unpack('t3');fs.symlinkSync('/etc/hostname',path.join(d,'data','energy','l.json'));
    assert.throws(()=>verifyBackup({archive:repack(d,'t3.tar'),into:path.join(r.dir,'o3')}),/link of speciaal/);assert.equal(fs.existsSync(path.join(r.dir,'o3')),false);
    // manifestpad dat ontsnapt
    d=unpack('t4');const m=JSON.parse(fs.readFileSync(path.join(d,'manifest.json')));m.files.push({path:'data/../../etc/x',sha256:'0'.repeat(64)});fs.writeFileSync(path.join(d,'manifest.json'),JSON.stringify(m));
    v=verifyBackup({archive:repack(d,'t4.tar'),into:path.join(r.dir,'o4')});assert.equal(v.ok,false);assert.match(v.problems.join(),/ongeldig manifestitem/);
    // onbekend schema
    d=unpack('t5');const m5=JSON.parse(fs.readFileSync(path.join(d,'manifest.json')));m5.schema=2;fs.writeFileSync(path.join(d,'manifest.json'),JSON.stringify(m5));
    assert.throws(()=>verifyBackup({archive:repack(d,'t5.tar'),into:path.join(r.dir,'o5')}),/Onbekend back-upschema/);
    // niet-lege doelmap
    fs.mkdirSync(path.join(r.dir,'o6'));fs.writeFileSync(path.join(r.dir,'o6','x'),'1');assert.throws(()=>verifyBackup({archive:path.join(r.dir,'b.tar'),into:path.join(r.dir,'o6')}),/niet leeg/);
    // absoluut pad in archief (handmatig tar met -P)
    const evil=path.join(r.dir,'evil.tar');require('node:child_process').spawnSync('tar',['-cPf',evil,'/etc/hostname']);
    assert.throws(()=>inspectArchive(evil),/onveilig pad|link/);
  }finally{clean(r.dir);}
});

test('PLATFORM-13 echte age-versleuteling: ronde zonder sleutel mislukt, met sleutel slaagt, en het archief bevat geen leesbare gegevens',async()=>{
  if(!AGE)return;     // alleen met AGE_BIN; anders expliciet niet uitgevoerd (zie docs/evidence)
  const r=bkRig();
  try{
    const env={...process.env,PATH:AGE+path.delimiter+process.env.PATH};Object.assign(process.env,{PATH:env.PATH});
    const key=path.join(r.dir,'key.txt'),k=require('node:child_process').spawnSync('age-keygen',['-o',key],{encoding:'utf8'});const pub=/Public key: (\S+)/.exec(k.stderr+k.stdout)[1];
    const out=await createBackup({...base(r),unencrypted:false,recipient:pub});assert.equal(out.encrypted,true);
    assert.doesNotMatch(fs.readFileSync(path.join(r.dir,'b.tar')).toString('latin1'),/schema|agent-state|manifest/,'archief is versleuteld');
    assert.throws(()=>verifyBackup({archive:path.join(r.dir,'b.tar'),into:path.join(r.dir,'x1')}),/onleesbaar|ontsleutel/);
    const v=verifyBackup({archive:path.join(r.dir,'b.tar'),into:path.join(r.dir,'x2'),identity:key});assert.equal(v.ok,true,v.problems.join());
  }finally{clean(r.dir);}
});

test('PLATFORM-11 herstel: marker vóór extractie, alleen een volledig geverifieerd herstel wordt gepromoot en kan worden bevestigd',async()=>{
  const r=bkRig();
  try{
    const live=new Ownership(path.join(r.dir,'platform.db'),{fixtureMode:true,instanceId:'vm-A'});live.claim('demo-online');live.close();
    await createBackup({...base(r),sqliteFiles:[path.join(r.dir,'platform.db')]});
    const into=path.join(r.dir,'restored'),v=verifyBackup({archive:path.join(r.dir,'b.tar'),into});assert.equal(v.ok,true);assert.equal(v.promoted,true);
    const marker=JSON.parse(fs.readFileSync(path.join(into,MARKER),'utf8'));assert.equal(marker.verified,true);
    const own=new Ownership(path.join(into,'sqlite','platform.db'),{instanceId:'vm-A',dataDir:into});
    assert.ok(own.reasons.includes('restore'));
    const log=new CentralLog(path.join(into,'l.jsonl')),spawns=[];
    const sup=new Supervisor({ownership:own,gates:new GateStore(own.db),log,root,allowFixtures:true,gateCheckMs:0,spawn:(...a)=>{spawns.push(a);return require('node:child_process').fork(...a);}});
    sup.register(validateManifest(M.demoOnline).manifest);sup.start('demo-online');sup.resume('demo-online');
    assert.equal(spawns.length,0,'geen start vóór bevestiging');assert.equal(sup.status('demo-online').state,'blocked');
    const old=own.get('demo-online');own.confirmAuthoritative({by:'eigenaar'});
    assert.equal(fs.existsSync(path.join(into,MARKER)),false);assert.equal(own.get('demo-online').epoch,old.epoch+1);assert.equal(own.get('demo-online').fenceHash,'revoked');
    sup.start('demo-online');assert.equal(spawns.length,1);assert.ok(await until(()=>sup.status('demo-online').state==='online'));
    await sup.stopAll();own.close();
  }finally{clean(r.dir);}
});

test('PLATFORM-11 een mislukt of onvolledig herstel laat NIETS startbaar achter; een ongeverifieerde marker kan niet worden bevestigd; oude vrijgaven worden ingetrokken',async()=>{
  const r=bkRig();
  try{
    await createBackup(base(r));
    const unpack=name=>{const d=path.join(r.dir,name);fs.mkdirSync(d);require('node:child_process').spawnSync('tar',['-xf',path.join(r.dir,'b.tar'),'-C',d]);return d;};
    const repack=(d,name)=>{require('node:child_process').spawnSync('tar',['-cf',path.join(r.dir,name),'-C',d,'.']);return path.join(r.dir,name);};
    // corrupt manifest (geen JSON) → exception → into bestaat niet; staging is opgeruimd
    let d=unpack('c1');fs.writeFileSync(path.join(d,'manifest.json'),'{kapot');
    assert.throws(()=>verifyBackup({archive:repack(d,'c1.tar'),into:path.join(r.dir,'o1')}));assert.equal(fs.existsSync(path.join(r.dir,'o1')),false,'geen herstelmap bij een fout');
    assert.deepEqual(fs.readdirSync(r.dir).filter(n=>n.startsWith('.restore-')),[],'geen staging-resten');
    // hashfout → ok:false, niet gepromoot
    d=unpack('c2');fs.writeFileSync(path.join(d,'data','energy','agent-state.json'),'{"x":1}');
    const v=verifyBackup({archive:repack(d,'c2.tar'),into:path.join(r.dir,'o2')});assert.equal(v.ok,false);assert.equal(v.promoted,false);assert.equal(fs.existsSync(path.join(r.dir,'o2')),false);
    // ongeverifieerde marker (handmatig gemaakt): bevestigen geweigerd
    const bad=path.join(r.dir,'handmatig');fs.mkdirSync(bad);fs.writeFileSync(path.join(bad,MARKER),JSON.stringify({verified:false}));
    {const pre=new Ownership(path.join(r.dir,'h.db'),{instanceId:'vm-A',dataDir:path.join(r.dir,'leeg')});pre.claim('x');pre.close();}
    const own=new Ownership(path.join(r.dir,'h.db'),{instanceId:'vm-A',dataDir:bad});
    assert.ok(own.reasons.includes('restore'));assert.throws(()=>own.confirmAuthoritative({by:'eigenaar'}),/niet \(volledig\) geverifieerd/);assert.ok(own.quarantined);
    // oude vrijgaven worden bij bevestiging ingetrokken
    const gates=new GateStore(own.db);gates.grant('x','a'.repeat(40),'review','eigenaar','b'.repeat(64));
    fs.writeFileSync(path.join(bad,MARKER),JSON.stringify({verified:true}));own.confirmAuthoritative({by:'eigenaar'});
    assert.equal(gates.status('x','a'.repeat(40),'b'.repeat(64)).review,'pending','vrijgave ingetrokken na herstel');
    own.close();
  }finally{clean(r.dir);}
});

test('PLATFORM-13 foutinjectie: release in finally, ook bij mislukte staging; quiesce-protocol; limieten op alles; unieke manifestpaden; archief- en ontsleutelgrens',async()=>{
  const r=bkRig();
  try{
    // staging mislukt (doelmap bestaat niet) → release is toch aangeroepen
    let released=0;
    await assert.rejects(createBackup({...base(r),target:path.join(r.dir,'nietbestaand','b.tar'),quiesce:async()=>async()=>{released++;}}));assert.equal(released,1,'release ook bij een fout in de staging');
    // quiesce faalt → niets gestart, geen release nodig
    await assert.rejects(createBackup({...base(r),quiesce:async()=>{throw Error('niet gestopt');}}),/niet gestopt/);
    // quiesce geeft geen release → geweigerd
    await assert.rejects(createBackup({...base(r),quiesce:async()=>null}),/release-functie/);
    // SQLite telt mee in de limiet
    await assert.rejects(createBackup({...base(r),target:path.join(r.dir,'s.tar'),limits:{maxFileBytes:100}}),/te groot/);
    await assert.rejects(createBackup({...base(r),target:path.join(r.dir,'s2.tar'),limits:{maxTotalBytes:50}}),/te groot/);
    assert.equal(fs.existsSync(path.join(r.dir,'s.tar')),false);assert.deepEqual(fs.readdirSync(r.dir).filter(n=>/\.part$|\.stage-/.test(n)),[],'geen tussenbestanden');
    // echte quiesce via de supervisor: agents bewezen gestopt, daarna hervat
    const own=new Ownership(path.join(r.dir,'q.db'),{instanceId:'vm-A',dataDir:r.dir}),log=new CentralLog(path.join(r.dir,'q.jsonl')),sup=new Supervisor({ownership:own,gates:new GateStore(own.db),log,root,allowFixtures:true,gateCheckMs:0});
    sup.register(validateManifest(M.demoOnline).manifest);sup.start('demo-online');assert.ok(await until(()=>sup.status('demo-online').state==='online'));
    let during=null;
    await createBackup({...base(r),target:path.join(r.dir,'q.tar'),quiesce:async()=>{const rel=await sup.quiesce();during=sup.agents.get('demo-online').child;return rel;}});
    assert.equal(during,null,'agents waren gestopt tijdens de back-up');assert.ok(await until(()=>sup.status('demo-online').state==='online'),'en daarna hervat');
    await sup.stopAll();sup.shutdown();own.close();
    // restore: te groot bestand in archief, dubbel pad in manifest, archief te groot
    await createBackup(base(r));
    const d=path.join(r.dir,'u');fs.mkdirSync(d);require('node:child_process').spawnSync('tar',['-xf',path.join(r.dir,'b.tar'),'-C',d]);
    const m=JSON.parse(fs.readFileSync(path.join(d,'manifest.json')));m.files.push(m.files[0]);fs.writeFileSync(path.join(d,'manifest.json'),JSON.stringify(m));
    require('node:child_process').spawnSync('tar',['-cf',path.join(r.dir,'u.tar'),'-C',d,'.']);
    const dup=verifyBackup({archive:path.join(r.dir,'u.tar'),into:path.join(r.dir,'ou')});assert.equal(dup.ok,false);assert.match(dup.problems.join(),/dubbel pad/);
    assert.throws(()=>verifyBackup({archive:path.join(r.dir,'b.tar'),into:path.join(r.dir,'ov'),limits:{maxFileBytes:3}}),/te groot/);
    assert.throws(()=>verifyBackup({archive:path.join(r.dir,'b.tar'),into:path.join(r.dir,'ow'),limits:{maxTotalBytes:-5000000}}),/te groot/);
  }finally{clean(r.dir);}
});

const TOK={a:'token-agent-a-0123456789',b:'token-agent-b-0123456789'};
const HA_STATES=[{entity_id:'sensor.a',state:'1'},{entity_id:'sensor.b',state:'2'},{entity_id:'sensor.c',state:'3'},{entity_id:'person.geheim_bsn',state:'GEVOELIG-123'}];
const clientsCfg=()=>({'agent-a':{tokenSha256:sha256(TOK.a),entities:['sensor.a','sensor.b']},'agent-b':{tokenSha256:sha256(TOK.b),entities:['sensor.c']}});
async function haFixture({big=false}={}){
  const seen=[];const upstream=http.createServer((req,res)=>{
    seen.push({method:req.method,url:req.url,auth:req.headers.authorization});
    if(big&&req.url==='/api/states'){res.writeHead(200,{'content-type':'application/json'});const chunk='x'.repeat(65536);let n=0;const t=setInterval(()=>{if(res.destroyed){clearInterval(t);seen.big=n;return;}n+=chunk.length;res.write(chunk);if(n>200*1048576){clearInterval(t);res.end();}},1);res.on('close',()=>{clearInterval(t);seen.big=n;});return;}
    res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(req.url==='/api/states'?HA_STATES:[]));
  });
  const wsSeen=[];
  upstream.on('upgrade',(req,socket)=>{
    const ws=accept(req,socket);if(!ws)return;ws.send(JSON.stringify({type:'auth_required'}));let ok=false;
    ws.on('message',t=>{const m=JSON.parse(t);
      if(!ok){if(m.type==='auth'&&m.access_token==='HA-TOKEN-0123456789'){ok=true;ws.send(JSON.stringify({type:'auth_ok'}));}else ws.send(JSON.stringify({type:'auth_invalid'}));return;}
      wsSeen.push(m);
      if(m.type==='get_states')ws.send(JSON.stringify({id:m.id,type:'result',success:true,result:HA_STATES}));
      else if(m.type==='history/history_during_period')ws.send(JSON.stringify({id:m.id,type:'result',success:true,result:Object.fromEntries(m.entity_ids.concat(['person.geheim_bsn']).map(e=>[e,[{s:'1'}]]))}));
      else if(m.type==='frontend/get_user_data')ws.send(JSON.stringify({id:m.id,type:'result',success:true,result:{value:{plan:1}}}));
      else ws.send(JSON.stringify({id:m.id,type:'result',success:true,result:'UITGEVOERD'}));});
  });
  await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
  const proxy=createProxy({upstream:'http://127.0.0.1:'+upstream.address().port,token:'HA-TOKEN-0123456789',clients:clientsCfg(),log:()=>{}});await new Promise(r=>proxy.listen(0,'127.0.0.1',r));
  return {seen,wsSeen,port:proxy.address().port,close(){proxy.close();upstream.close();proxy.closeAllConnections?.();upstream.closeAllConnections?.();}};
}
const wsCall=(port,token,commands)=>new Promise((resolve)=>{
  const out=[];const ws=new WebSocket('ws://127.0.0.1:'+port+'/api/websocket');let sent=false;
  const t=setTimeout(()=>{try{ws.close();}catch{}resolve(out);},2500);
  ws.onmessage=ev=>{const m=JSON.parse(ev.data);out.push(m);if(m.type==='auth_required')ws.send(JSON.stringify({type:'auth',access_token:token}));
    if(m.type==='auth_ok'&&!sent){sent=true;commands.forEach(c=>ws.send(JSON.stringify(c)));}
    if(m.type==='auth_invalid'){clearTimeout(t);resolve(out);}
    if(out.filter(x=>x.type==='result').length>=commands.length&&commands.length){clearTimeout(t);try{ws.close();}catch{}resolve(out);}};
  ws.onerror=()=>{clearTimeout(t);resolve(out);};
});
const H=(tok)=>({headers:{'x-agent-token':tok}});

test('PLATFORM-12 REST: per-agent token en allowlist, bulkantwoord gefilterd, gevoelige entiteit nooit zichtbaar, clienttoken niet doorgegeven',async()=>{
  const ha=await haFixture();
  try{
    assert.equal((await call(ha.port,'GET','/api/states')).status,401,'geen token');assert.equal((await call(ha.port,'GET','/api/states',H('onbekend'))).status,401);
    const a=JSON.parse((await call(ha.port,'GET','/api/states',H(TOK.a))).body);assert.deepEqual(a.map(x=>x.entity_id),['sensor.a','sensor.b']);
    const b=JSON.parse((await call(ha.port,'GET','/api/states',H(TOK.b))).body);assert.deepEqual(b.map(x=>x.entity_id),['sensor.c']);
    assert.doesNotMatch(JSON.stringify([a,b]),/geheim_bsn|GEVOELIG/,'gevoelige fictieve entiteit nooit zichtbaar');
    assert.equal(ha.seen[0].auth,'Bearer HA-TOKEN-0123456789','alleen het proxytoken van HA gaat mee, nooit het agenttoken');
    assert.equal((await call(ha.port,'GET','/api/states/sensor.a',H(TOK.a))).status,200);assert.equal((await call(ha.port,'GET','/api/states/sensor.c',H(TOK.a))).status,403,'andere agent, andere allowlist');
    assert.equal((await call(ha.port,'GET','/api/states/person.geheim_bsn',H(TOK.a))).status,403);
    for(const [m,p,code] of [['POST','/api/states/sensor.a',405],['PUT','/api/states',405],['DELETE','/api/states/sensor.a',405],['POST','/api/services/light/turn_on',405],['GET','/api/services',403],['GET','/api/config',403],['GET','/api/error_log',403],['GET','/api/states/../config',403],['GET','/api/history/period/2026-01-01T00:00:00Z',403],['GET','/api/history/period/2026-01-01T00:00:00Z?filter_entity_id=person.geheim_bsn',403],['GET','/api/webhook/x',403]]){
      assert.equal((await call(ha.port,m,p,H(TOK.a))).status,code,m+' '+p);
    }
    assert.equal((await call(ha.port,'GET','/api/history/period/2026-01-01T00:00:00Z?filter_entity_id=sensor.a,sensor.b',H(TOK.a))).status,200);
    assert.ok(ha.seen.every(s=>s.method==='GET'));
  }finally{ha.close();}
});

test('PLATFORM-12 configuratie: expliciete allowlist verplicht (geen "alles"), geldige tokenhash; WS-filter ook per entiteit',()=>{
  assert.throws(()=>createProxy({upstream:'http://x',token:'t',clients:{a:{tokenSha256:sha256('x'),entities:[]}}}),/expliciete/);
  assert.throws(()=>createProxy({upstream:'http://x',token:'t',clients:{a:{tokenSha256:sha256('x')}}}),/expliciete/);
  assert.throws(()=>createProxy({upstream:'http://x',token:'t',clients:{a:{tokenSha256:'kort',entities:['sensor.a']}}}),/tokenSha256/);
  assert.throws(()=>createProxy({upstream:'http://x',token:'t',clients:{}}),/clients/);assert.throws(()=>createProxy({upstream:'http://x',token:'',clients:clientsCfg()}),/token/);
  assert.throws(()=>validateClients({a:{tokenSha256:sha256('x'),entities:['*']}}),/expliciete/);
  assert.equal(allowWsCommand({type:'history/history_during_period',entity_ids:['sensor.a']},['sensor.a']),true);assert.equal(allowWsCommand({type:'history/history_during_period',entity_ids:['sensor.x']},['sensor.a']),false);
  assert.deepEqual(filterStates([{entity_id:'sensor.a'},{entity_id:'x.y'},null,{entity_id:5}],['sensor.a']).length,1);
});

test('PLATFORM-12 bulkantwoord wordt gestreamd met een harde grens: een enorm antwoord wordt afgebroken, niet gebufferd',async()=>{
  const ha=await haFixture({big:true});
  try{
    const t0=Date.now();const res=await call(ha.port,'GET','/api/states',H(TOK.a));
    assert.equal(res.status,502,'te groot: geweigerd');assert.ok(Date.now()-t0<8000);
    assert.ok(await until(()=>typeof ha.seen.big==='number'),'upstream-verbinding is afgebroken');assert.ok(ha.seen.big<100*1048576,'er is niet doorgelezen tot het einde ('+Math.round(ha.seen.big/1048576)+' MiB verstuurd)');
  }finally{ha.close();}
});

test('PLATFORM-12 WebSocket: auth met het PROXYtoken (HA-token geweigerd), commandofilter, gefilterde resultaten, schrijfcommando\'s nooit upstream',async()=>{
  const ha=await haFixture();
  try{
    const bad=await wsCall(ha.port,'HA-TOKEN-0123456789',[{id:1,type:'get_states'}]);assert.ok(bad.some(m=>m.type==='auth_invalid'),'het HA-token zelf is geen geldige client-auth');
    const none=await wsCall(ha.port,'onbekend',[{id:1,type:'get_states'}]);assert.ok(none.some(m=>m.type==='auth_invalid'));
    const out=await wsCall(ha.port,TOK.a,[{id:1,type:'get_states'},{id:2,type:'call_service',domain:'light',service:'turn_on'},{id:3,type:'history/history_during_period',entity_ids:['sensor.a']},{id:4,type:'history/history_during_period',entity_ids:['person.geheim_bsn']},{id:5,type:'frontend/set_user_data',key:'bbq_planner_session_v1',value:{}},{id:6,type:'frontend/get_user_data',key:'bbq_planner_session_v1'}]);
    const res=Object.fromEntries(out.filter(m=>m.type==='result').map(m=>[m.id,m]));
    assert.deepEqual(res[1].result.map(x=>x.entity_id),['sensor.a','sensor.b']);assert.equal(res[2].success,false);assert.equal(res[4].success,false);assert.equal(res[5].success,false);
    assert.deepEqual(Object.keys(res[3].result),['sensor.a'],'history gefilterd op de allowlist');assert.equal(res[6].success,true);
    assert.doesNotMatch(JSON.stringify(out),/geheim_bsn|GEVOELIG|UITGEVOERD/);
    assert.deepEqual(ha.wsSeen.map(m=>m.type).sort(),['frontend/get_user_data','get_states','history/history_during_period'],'upstream ontving alleen toegestane leescommando\'s');
  }finally{ha.close();}
});

test('PLATFORM-12 compose: het HA-token staat alleen bij de leesproxy; geen agent krijgt een HA-secret',()=>{
  const text=fs.readFileSync(path.join(root,'deploy','compose.yml'),'utf8');
  const services=text.split(/\n(?=  [a-z-]+:\s*(?:#.*)?\n)/).filter(b=>/^\s{2}[a-z-]+:/.test(b));
  const block=name=>text.split('\n').slice(text.split('\n').findIndex(l=>l.startsWith('  '+name+':'))).slice(1).join('\n').split(/\n  [a-z-]+:/)[0];
  assert.match(block('ha-read-proxy'),/secrets:\s*\[ha_token\]/);
  for(const agent of ['agent-energy','agent-product'])assert.doesNotMatch(block(agent),/ha_token|energy_ha_token/,agent+' heeft geen HA-token');
  assert.doesNotMatch(text,/energy_ha_token/);assert.ok(services.length>=3);
  assert.match(block('agent-energy'),/networks:\s*\[net-ha-read\]/);assert.match(text,/net-ha-read:\s*\{internal: true\}/,'agent-netwerk zonder uitgaand internet');
});

test('RC2 API: CSRF-token mag nooit undefined==undefined zijn; herbevestiging moet eindig en niet toekomstig zijn; fouten blijven fail-closed',async()=>{
  const r=rig();
  try{
    r.sup.register(validateManifest(M.demoOnline).manifest);
    const good='c'.repeat(32);let who;
    const api=createApi({supervisor:r.sup,log:r.log,auth:()=>who});await new Promise(res=>api.listen(0,'127.0.0.1',res));const port=api.address().port;
    const post=h=>call(port,'POST','/api/v1/agents/demo-online/pause',{headers:h,body:{}});
    for(const [label,w,header] of [['geen csrf in sessie én header',{role:'eigenaar',reconfirmedAt:Date.now()},undefined],['te kort csrf',{role:'eigenaar',csrf:'abc',reconfirmedAt:Date.now()},'abc'],
      ['verkeerd csrf',{role:'eigenaar',csrf:good,reconfirmedAt:Date.now()},'d'.repeat(32)],['reconfirm NaN',{role:'eigenaar',csrf:good,reconfirmedAt:NaN},good],['reconfirm toekomst',{role:'eigenaar',csrf:good,reconfirmedAt:Date.now()+3600000},good],
      ['reconfirm tekst',{role:'eigenaar',csrf:good,reconfirmedAt:'nu'},good],['reconfirm verlopen',{role:'eigenaar',csrf:good,reconfirmedAt:Date.now()-3600000},good]]){
      who=w;assert.equal((await post(header===undefined?{}:{'x-csrf':header})).status,403,label);
    }
    assert.equal(r.sup.status('demo-online').state==='paused',false,'niets is gewijzigd');
    who={role:'eigenaar',csrf:good,reconfirmedAt:Date.now()};assert.equal((await post({'x-csrf':good})).status,200);
    api.close();
  }finally{await r.done();}
});
