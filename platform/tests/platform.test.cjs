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
const {judge,allowWsCommand,createProxy}=require('../connectors/ha-read-proxy.cjs');
const {createApi}=require('../api/server.cjs');
const M=require('../fixtures/manifests.cjs');
const root=path.resolve(__dirname,'..');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'plat-'));
const clean=d=>fs.rmSync(d,{recursive:true,force:true,maxRetries:5,retryDelay:100});
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=5000)=>{const end=Date.now()+ms;while(Date.now()<end){if(f())return true;await wait(25);}return false;};
const rig=(over={})=>{
  const dir=temp(),own=new Ownership(path.join(dir,'own.db'),{instanceId:'vm-A',dataDir:dir,...over.own});
  const log=new CentralLog(path.join(dir,'log','platform.jsonl'));
  const gates=new GateStore(own.db);
  const spawns=[];const spy=(...a)=>{spawns.push(a[0]);return require('node:child_process').fork(...a);};
  const sup=new Supervisor({ownership:own,gates,log,root,baseDelayMs:20,allowFixtures:true,spawn:spy,...over.sup});
  return {dir,own,log,sup,gates,spawns,async done(){await sup.stopAll();own.close();clean(dir);}};
};
const live=(extra={})=>validateManifest({...M.demoOnline,id:'live-x',name:'Live X',source:'live',...extra}).manifest;

test('manifest: geldig, ongeldig en geblokkeerde effecten',()=>{
  assert.equal(validateManifest(M.demoOnline).ok,true);
  const bad=[[{...M.demoOnline,effects:['physical']},/geblokkeerd/],[{...M.demoOnline,effects:['code_execution']},/alleen voor quality/],[{...M.demoOnline,coreVersion:'^1.0.0'},/exacte versie/],
    [{...M.demoOnline,entry:'../x.cjs'},/entry/],[{...M.demoOnline,level:5},/level/],[{...M.demoOnline,extra:1},/onbekend veld/],[{...M.demoOnline,schedule:{intervalSec:5}},/intervalSec/],[{...M.demoOnline,id:'Bad Id'},/id/]];
  for(const [m,re] of bad){const r=validateManifest(m);assert.equal(r.ok,false);assert.match(r.errors.join(),re);}
});

test('PLATFORM-10 eigenaarschap: eerste claim, herstart en overdracht zijn gescheiden; er wordt nooit stil overschreven',()=>{
  const {own,done}=rig();
  try{
    const a=own.claim('x');assert.equal(a.epoch,1);assert.equal(own.verify('x',a.epoch,a.fence),true);
    assert.throws(()=>own.claim('x'),/al een eigenaar/,'tweede claim overschrijft niet');
    const b=own.restart('x');assert.equal(b.epoch,2);assert.throws(()=>own.verify('x',a.epoch,a.fence),FencedError,'oud proces is ongeldig');assert.throws(()=>own.verify('x',b.epoch,'verkeerd'),FencedError);
    own.beginHandover('x');assert.throws(()=>own.verify('x',b.epoch,b.fence),/niet platform-eigen/);assert.throws(()=>own.restart('x'),FencedError,'geen herstart tijdens overdracht');
    assert.throws(()=>own.completeHandover('x','external:ha-app',{}),/bevestiging/);
    const ext=own.completeHandover('x','external:ha-app',{ownerConfirmed:true,checkpointOk:true});assert.equal(ext.epoch,3);
    assert.throws(()=>own.restart('x'),FencedError,'externe eigenaar: platform start niet');assert.throws(()=>own.verify('x',3,ext.fence),/niet platform-eigen/);
    own.beginHandover('x');const back=own.completeHandover('x','platform',{ownerConfirmed:true,checkpointOk:true});assert.equal(back.epoch,4);assert.equal(own.verify('x',4,back.fence),true);
  }finally{done();}
});

test('PLATFORM-10 twee supervisors op hetzelfde register: de tweede weigert (exclusieve proceslock)',()=>{
  const dir=temp();
  try{
    const first=new Ownership(path.join(dir,'o.db'),{instanceId:'vm-A'});
    assert.throws(()=>new Ownership(path.join(dir,'o.db'),{instanceId:'vm-A'}),e=>e.code==='ELOCKED');
    first.close();const again=new Ownership(path.join(dir,'o.db'),{instanceId:'vm-A'});again.close();
  }finally{clean(dir);}
});

test('PLATFORM-10 kloon, klok terug, herstelmarkering en verouderde snapshot (externe getuige) geven quarantaine',()=>{
  const dir=temp();
  try{
    const file=path.join(dir,'o.db'),witness=path.join(dir,'witness','w.json');let now=1_000_000_000_000;
    const first=new Ownership(file,{instanceId:'vm-A',clock:()=>now,witnessFile:witness});first.claim('x');first.restart('x');first.close();
    // 1. kloon met andere instantie
    const clone=new Ownership(file,{instanceId:'vm-B',clock:()=>now,witnessFile:witness});assert.ok(clone.reasons.includes('instance'));assert.throws(()=>clone.claim('y'),/quarantaine/);
    clone.confirmAuthoritative({by:'eigenaar'});assert.equal(clone.quarantined,false);assert.equal(clone.get('x').epoch,3,'epochs omhoog');assert.throws(()=>clone.verify('x',3,'oude-fence'),FencedError,'fences ingetrokken');clone.close();
    // 2. klok terug
    now-=3600000;const back=new Ownership(file,{instanceId:'vm-B',clock:()=>now,witnessFile:witness});assert.ok(back.reasons.includes('clock'));back.close();now+=3600000;
    // 3. snapshot-terugzet met IDENTIEKE instanceId en nieuwere klok: alleen de externe getuige (andere schijf) ziet het
    const snap=path.join(dir,'snap.db');const live1=new Ownership(file,{instanceId:'vm-B',clock:()=>now,witnessFile:witness});live1.confirmAuthoritative({by:'eigenaar'});fs.copyFileSync(file,snap);
    live1.restart('x');live1.restart('x');live1.close();                                  // het echte systeem gaat verder; de getuige weet dat
    now+=7200000;
    const restored=new Ownership(snap,{instanceId:'vm-B',clock:()=>now,witnessFile:witness});
    assert.ok(restored.reasons.includes('witness'),'oude snapshot herkend door de getuige: '+restored.reasons);assert.throws(()=>restored.restart('x'),/quarantaine/);restored.close();
    // 4. zonder getuige blijft dit scenario ONGEDETECTEERD: gedocumenteerd restrisico, getest zodat het niet stilzwijgend verdwijnt
    const blind=new Ownership(snap,{instanceId:'vm-B',clock:()=>now});assert.equal(blind.quarantined,false,'zonder externe getuige geen detectie (restrisico, zie FENCING.md)');blind.close();
    // 5. getuige verdwenen
    fs.rmSync(path.dirname(witness),{recursive:true});const lost=new Ownership(file,{instanceId:'vm-B',clock:()=>now,witnessFile:witness});assert.ok(lost.reasons.includes('witness-missing'));lost.close();
  }finally{clean(dir);}
});

test('PLATFORM-09 een live-agent zonder commitgebonden vrijgave wordt nooit gestart (start, hervatten en automatische herstart)',async()=>{
  const r=rig();
  try{
    const m=live({commit:'a'.repeat(40)});r.sup.register(m);
    r.sup.start('live-x');r.sup.resume('live-x');r.sup.agents.get('live-x').paused=false;r.sup.start('live-x');
    assert.equal(r.spawns.length,0,'geen enkele fork');assert.equal(r.sup.status('live-x').state,'awaiting_review');
    // Vrijgave voor een ANDERE commit telt niet.
    for(const g of ['review','consent','fieldValidation'])r.gates.grant('live-x','b'.repeat(40),g,'eigenaar');
    r.sup.start('live-x');assert.equal(r.spawns.length,0,'andere commit: nog steeds geweigerd');
    // Gedeeltelijke vrijgave telt niet.
    r.gates.grant('live-x','a'.repeat(40),'review','eigenaar');r.sup.start('live-x');assert.equal(r.spawns.length,0);assert.equal(r.sup.status('live-x').state,'awaiting_consent');
    r.gates.grant('live-x','a'.repeat(40),'consent','eigenaar');r.sup.start('live-x');assert.equal(r.spawns.length,0);assert.equal(r.sup.status('live-x').state,'awaiting_field_validation');
    r.gates.grant('live-x','a'.repeat(40),'fieldValidation','eigenaar');r.sup.start('live-x');assert.equal(r.spawns.length,1,'volledige vrijgave voor deze commit');
    assert.ok(await until(()=>r.sup.status('live-x').state==='online'));
  }finally{await r.done();}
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

test('PLATFORM-10 een agentschrijfactie met een oude fence wordt geweigerd en stopt de agent',async()=>{
  const r=rig();let api=null;
  try{
    r.sup.register(validateManifest(M.demoOnline).manifest);r.sup.start('demo-online');
    assert.ok(await until(()=>r.sup.status('demo-online').state==='online'));
    const id=r.sup.agents.get('demo-online').identity;
    api=createApi({supervisor:r.sup,log:r.log});await new Promise(res=>api.listen(0,'127.0.0.1',res));const port=api.address().port;
    const hdr=(fence,epoch=id.epoch)=>({'x-agent-id':'demo-online','x-agent-epoch':String(epoch),'x-agent-fence':fence});
    assert.equal((await call(port,'POST','/agent/v1/report',{headers:hdr(id.fence),body:{message:'ok'}})).status,200);
    assert.equal((await call(port,'POST','/agent/v1/report',{headers:hdr('fout'+id.fence.slice(4)),body:{message:'x'}})).status,409);
    assert.ok(await until(()=>r.sup.agents.get('demo-online').child===null,5000),'agent is gestopt');
    assert.match(r.sup.agents.get('demo-online').blocked||'',/fencing/);
  }finally{try{api&&api.close();}catch{}await r.done();}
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
    const own=new Ownership(file,{instanceId:'vm-OTHER'}),log=new CentralLog(path.join(dir,'l.jsonl')),spawns=[];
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
    assert.throws(()=>verifyBackup({archive:repack(d,'t3.tar'),into:path.join(r.dir,'o3')}),/link of speciaal/);assert.deepEqual(fs.readdirSync(path.join(r.dir,'o3')),[]);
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

test('PLATFORM-11 herstel is duurzaam in quarantaine: echt starten vanuit een herstelde map faalt tot de eigenaar bevestigt',async()=>{
  const r=bkRig();
  try{
    // Een eerste platform schrijft zijn register mee in de back-up.
    const live=new Ownership(path.join(r.dir,'platform.db'),{instanceId:'vm-A'});live.claim('demo-online');live.close();
    await createBackup({...base(r),sqliteFiles:[path.join(r.dir,'platform.db')]});
    const into=path.join(r.dir,'restored'),v=verifyBackup({archive:path.join(r.dir,'b.tar'),into});assert.equal(v.ok,true);assert.ok(fs.existsSync(path.join(into,MARKER)));
    // Zelfde instanceId (zelfde VM, bijv. herstel op dezelfde machine): de markering alleen is genoeg voor quarantaine.
    const own=new Ownership(path.join(into,'sqlite','platform.db'),{instanceId:'vm-A',dataDir:into});
    assert.ok(own.reasons.includes('restore'));
    const log=new CentralLog(path.join(into,'l.jsonl')),spawns=[];
    const sup=new Supervisor({ownership:own,gates:new GateStore(own.db),log,root,allowFixtures:true,spawn:(...a)=>{spawns.push(a);return require('node:child_process').fork(...a);}});
    sup.register(validateManifest(M.demoOnline).manifest);sup.start('demo-online');sup.resume('demo-online');
    assert.equal(spawns.length,0,'geen start vóór bevestiging');assert.equal(sup.status('demo-online').state,'blocked');
    const old=own.get('demo-online');own.confirmAuthoritative({by:'eigenaar'});
    assert.equal(fs.existsSync(path.join(into,MARKER)),false,'markering verwijderd na bevestiging');assert.equal(own.get('demo-online').epoch,old.epoch+1,'epoch omhoog');assert.equal(own.get('demo-online').fenceHash,'revoked','oude fences ingetrokken');
    sup.start('demo-online');assert.equal(spawns.length,1);assert.ok(await until(()=>sup.status('demo-online').state==='online'));
    await sup.stopAll();own.close();
  }finally{clean(r.dir);}
});

test('PLATFORM-12 HA-leesproxy: alleen vaste GET-routes, token van de client wordt niet doorgegeven, rest geweigerd',async()=>{
  const seen=[];
  const upstream=http.createServer((req,res)=>{seen.push({method:req.method,url:req.url,auth:req.headers.authorization});res.writeHead(200,{'content-type':'application/json'});res.end('[]');});
  await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
  const proxy=createProxy({upstream:'http://127.0.0.1:'+upstream.address().port,token:'PROXY-TOKEN-0123456789',entities:['sensor.a','sensor.b'],log:()=>{}});await new Promise(r=>proxy.listen(0,'127.0.0.1',r));const port=proxy.address().port;
  try{
    assert.equal((await call(port,'GET','/api/states',{headers:{authorization:'Bearer CLIENT-TOKEN'}})).status,200);
    assert.equal(seen[0].auth,'Bearer PROXY-TOKEN-0123456789','alleen het proxytoken gaat mee');
    assert.equal((await call(port,'GET','/api/states/sensor.a')).status,200);assert.equal((await call(port,'GET','/api/states/sensor.geheim')).status,403,'entiteit-allowlist');
    for(const [m,p,code] of [['POST','/api/states/sensor.a',405],['PUT','/api/states',405],['DELETE','/api/states/sensor.a',405],['POST','/api/services/light/turn_on',405],['GET','/api/services',403],['GET','/api/config',403],['GET','/api/error_log',403],
      ['GET','/api/states/../config',403],['GET','/api/states/sensor.a/../../config',403],['GET','/api/history/period/2026-01-01T00:00:00Z',403],['GET','/api/history/period/2026-01-01T00:00:00Z?filter_entity_id=sensor.geheim',403],['GET','/api/webhook/x',403],['GET','/api/websocket',403]]){
      const r=await call(port,m,p);assert.equal(r.status,code,m+' '+p);
    }
    assert.equal((await call(port,'GET','/api/history/period/2026-01-01T00:00:00Z?filter_entity_id=sensor.a,sensor.b&minimal_response=false')).status,200);
    assert.ok(seen.every(s=>s.method==='GET'),'upstream ontving uitsluitend GET');
    assert.equal(allowWsCommand({type:'get_states'}),true);assert.equal(allowWsCommand({type:'frontend/get_user_data',key:'bbq_planner_session_v1'}),true);
    for(const bad of [{type:'call_service',domain:'light'},{type:'frontend/get_user_data',key:'ander'},{type:'frontend/set_user_data',key:'bbq_planner_session_v1'},{type:'subscribe_events'},{type:'history/history_during_period',entity_ids:['x;y']},null,'get_states'])assert.equal(allowWsCommand(bad),false,JSON.stringify(bad));
    assert.throws(()=>createProxy({upstream:'http://x',token:''}),/token/);
  }finally{proxy.close();upstream.close();}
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
