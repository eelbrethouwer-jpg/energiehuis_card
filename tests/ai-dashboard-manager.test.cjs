'use strict';
// AI Dashboard Management (prototype). Synthetische dashboards; de WebSocket-test gebruikt een echte lokale WebSocket-server die het HA-protocol nabootst. Niet getest tegen een echte Home Assistant.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),{execSync}=require('node:child_process');
const T=path.resolve(__dirname,'../tools/dashboard-manager');
const G=require(T+'/guard.cjs'),{diff}=require(T+'/diff.cjs'),{HaSocket}=require(T+'/ws-client.cjs'),{YamlFileBackend,WsBackend}=require(T+'/backends.cjs'),{DashboardManager}=require(T+'/manager.cjs'),{readToken}=require(T+'/cli.cjs');
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'dm-'));
const GOOD={views:[{path:'energie',title:'Energie',cards:[{type:'markdown',content:'Beta'},{type:'entities',entities:['sensor.a',{entity:'sensor.b'}]},{type:'gauge',entity:'sensor.a',tap_action:{action:'more-info'}}]}]};
const STATES={'sensor.a':{entity_id:'sensor.a'},'sensor.b':{entity_id:'sensor.b'},'switch.x':{entity_id:'switch.x'}};

test('guard: alleen weergave; bediening, servicecalls, aangepaste kaarten en niet-leesbare domeinen worden geweigerd', () => {
  assert.deepEqual(G.validate(GOOD,{states:Object.keys(STATES)}).errors,[]);
  const bad=[{type:'button',entity:'sensor.a'},{type:'custom:mushroom',entity:'sensor.a'},{type:'entities',entities:['switch.x']},{type:'entities',entities:[{entity:'light.y'}]},{type:'gauge',entity:'sensor.a',tap_action:{action:'call-service',service:'light.turn_on'}},
    {type:'gauge',entity:'sensor.a',tap_action:{action:'url',url_path:'http://x'}},{type:'markdown',content:'x',service:'a.b'},{type:'entities',entities:[{type:'call-service',name:'x',service:'a.b'}]},{type:'iframe',url:'http://x'}];
  for(const card of bad)assert.ok(G.validate({views:[{cards:[card]}]}).errors.length>0,JSON.stringify(card));
  for(const cfg of [null,[],{},{views:[]},{views:[{path:'BAD PATH'}]},{views:[{path:'a'},{path:'a'}]}])assert.ok(G.validate(cfg).errors.length>0,JSON.stringify(cfg));
  assert.ok(G.validate({views:[{cards:[{type:'markdown',content:'x'.repeat(300000)}]}]}).errors.some(e=>/te groot/.test(e)));
});
test('guard: ontbrekende entiteiten worden gemeld en de hash is stabiel (sleutelvolgorde maakt niets uit)', () => {
  const v=G.validate(GOOD,{states:['sensor.a']});assert.ok(v.warnings.some(w=>/sensor\.b/.test(w)));
  assert.equal(G.sha256({b:1,a:{d:1,c:2}}),G.sha256({a:{c:2,d:1},b:1}));assert.notEqual(G.sha256({a:1}),G.sha256({a:2}));
});
test('diff toont toegevoegde en verwijderde regels en herkent identieke configuraties', () => {
  const d=diff(GOOD,{views:[{path:'energie',title:'Energie',cards:[{type:'markdown',content:'Beta 2'}]}]});assert.ok(d.summary.added>0&&d.summary.removed>0);assert.ok(d.lines.some(l=>l.startsWith('+ ')&&l.includes('Beta 2')));
  assert.equal(diff(GOOD,JSON.parse(JSON.stringify(GOOD))).summary.identical,true);assert.ok(diff(null,GOOD).summary.added>0);
});

// ---- echte WebSocket-server die het HA-protocol nabootst (alleen voor de test)
function wsServer({token='geheim-token',dashboards={'ai-dashboard-beta':{views:[{path:'start',cards:[{type:'markdown',content:'oud'}]}]},'andere-pagina':{views:[{cards:[]}]}}}={}){
  const log=[],srv=http.createServer();
  srv.on('upgrade',(req,sock)=>{
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
    const send=o=>{const b=Buffer.from(JSON.stringify(o)),h=b.length<126?Buffer.from([0x81,b.length]):Buffer.from([0x81,126,b.length>>8,b.length&255]);sock.write(Buffer.concat([h,b]));};
    let buf=Buffer.alloc(0);send({type:'auth_required'});
    sock.on('data',d=>{buf=Buffer.concat([buf,d]);for(;;){
      if(buf.length<2)return;let len=buf[1]&127,off=2;if(len===126){if(buf.length<4)return;len=buf.readUInt16BE(2);off=4;}if(buf.length<off+4+len)return;
      const op=buf[0]&15,mask=buf.subarray(off,off+4),pay=Buffer.from(buf.subarray(off+4,off+4+len));for(let i=0;i<len;i++)pay[i]^=mask[i%4];buf=buf.subarray(off+4+len);
      if(op===8){sock.end();return;}if(op!==1)continue;
      const m=JSON.parse(pay.toString());log.push(m.type==='auth'?{type:'auth'}:m);
      if(m.type==='auth')return send(m.access_token===token?{type:'auth_ok'}:{type:'auth_invalid'});
      const ok=r=>send({id:m.id,type:'result',success:true,result:r}),fail=c=>send({id:m.id,type:'result',success:false,error:{code:c}});
      if(m.type==='get_states')return ok(Object.values(STATES));
      if(m.type==='lovelace/dashboards/list')return ok(Object.keys(dashboards).map(u=>({url_path:u,title:u,mode:'storage',show_in_sidebar:true})));
      if(m.type==='lovelace/config')return dashboards[m.url_path]?ok(dashboards[m.url_path]):fail('config_not_found');
      if(m.type==='lovelace/config/save'){dashboards[m.url_path]=m.config;return ok(null);}
      fail('unknown_command');}});
    sock.on('error',()=>{});
  });
  return new Promise(r=>srv.listen(0,'127.0.0.1',()=>r({url:`ws://127.0.0.1:${srv.address().port}/api/websocket`,log,dashboards,close:()=>srv.close()})));
}
test('WebSocket-client: echte verbinding, harde allowlist van berichttypen en een token dat nergens terugkomt', async () => {
  const s=await wsServer();
  try{
    const sock=await new HaSocket({url:s.url,token:'geheim-token'}).connect();
    assert.equal((await sock.request('lovelace/dashboards/list')).length,2);assert.ok((await sock.request('get_states')).length>0);
    await assert.rejects(sock.request('call_service',{domain:'light',service:'turn_on'}),/niet toegestaan/);
    await assert.rejects(sock.request('lovelace/config/save',{url_path:'x-y',config:{}}),/niet toegestaan/,'schrijven zonder write-vlag is geweigerd');
    await assert.rejects(sock.request('config/storage/save'),/niet toegestaan/);
    assert.ok(!s.log.some(m=>['call_service','config/storage/save'].includes(m.type)),'geweigerde types verlaten het proces niet');
    sock.close();
    const err=await new HaSocket({url:s.url,token:'fout-token-123'}).connect().catch(e=>e);assert.match(err.message,/weigerde het token/);assert.ok(!err.message.includes('fout-token-123'));
    assert.throws(()=>new HaSocket({url:'http://x',token:'t'}),/ws-url/);assert.throws(()=>new HaSocket({url:s.url,token:'a b'}),/token/);
  }finally{s.close();}
});

function setup(over={}){
  const dir=tmp(),states=STATES,store={};
  const target=over.target||new YamlFileBackend({dir:path.join(dir,'dashboards')});
  const reader=over.reader||{list:async()=>[{url_path:'ai-dashboard-beta',title:'AI Dashboard Beta',mode:'yaml'}],states:async()=>states,read:u=>target.read(u)};
  const cfg={allowedDashboards:['ai-dashboard-beta'],backupDir:path.join(dir,'backups'),proposalsDir:path.join(dir,'proposals'),exportDir:path.join(dir,'export'),auditFile:path.join(dir,'audit.jsonl'),statusFile:path.join(dir,'status.json'),applyEnabled:true,...over.cfg};
  fs.mkdirSync(cfg.proposalsDir,{recursive:true});
  let t=Date.UTC(2026,11,20,10,0,0);const m=new DashboardManager({reader,target,cfg,clock:()=>(t+=1000)});
  return {dir,m,cfg,target,propose:(name,c)=>fs.writeFileSync(path.join(cfg.proposalsDir,name),JSON.stringify(c))};
}
test('toepassen: alleen met allowlist, validatie, goedgekeurde hash, back-up en controle achteraf; daarna terugzetten', async () => {
  const {m,target,propose,cfg}=setup();
  assert.equal(await target.read('ai-dashboard-beta'),null);
  const sha=G.sha256(GOOD);
  let r=await m.apply('ai-dashboard-beta',GOOD,{});assert.equal(r.applied,false);assert.match(r.refused,/hash/);                          // zonder goedkeuring niets
  r=await m.apply('ai-dashboard-beta',GOOD,{approveSha:'0'.repeat(64)});assert.equal(r.applied,false);assert.equal(await target.read('ai-dashboard-beta'),null);
  r=await m.apply('ai-dashboard-beta',GOOD,{approveSha:sha});assert.equal(r.applied,true);assert.equal(r.backupId,null,'er was nog geen vorige versie');assert.equal(G.sha256(await target.read('ai-dashboard-beta')),sha);
  const v2={views:[{path:'energie',cards:[{type:'markdown',content:'Beta 2'}]}]},sha2=G.sha256(v2);
  r=await m.apply('ai-dashboard-beta',v2,{approveSha:sha2});assert.equal(r.applied,true);assert.match(r.backupId,/^\d{8}T\d{6}Z-[0-9a-f]{12}$/);assert.equal(m.listBackups('ai-dashboard-beta').length,1);
  const back=await m.rollback('ai-dashboard-beta',r.backupId);assert.equal(back.restored,r.backupId);assert.equal(G.sha256(await target.read('ai-dashboard-beta')),sha,'vorige versie hersteld');
  assert.equal(m.listBackups('ai-dashboard-beta').length,2,'ook de versie vóór het terugzetten is bewaard');
  const audit=fs.readFileSync(cfg.auditFile,'utf8');assert.doesNotMatch(audit,/Beta 2|geheim|token/);assert.match(audit,/"result":"applied"/);assert.match(audit,/"result":"restored"/);
  const status=JSON.parse(fs.readFileSync(cfg.statusFile,'utf8'));assert.equal(status.schema,'aio-dashboard-status/1');assert.ok(status.openAcceptance.length>0);
});
test('toepassen weigert: ongeldige config, ontbrekende entiteit, ander dashboard, uitgeschakelde modus', async () => {
  const {m}=setup(),sha=c=>G.sha256(c);
  const withSwitch={views:[{cards:[{type:'entities',entities:['switch.x']}]}]};
  assert.match((await m.apply('ai-dashboard-beta',withSwitch,{approveSha:sha(withSwitch)})).refused,/validatiefouten/);
  const missing={views:[{cards:[{type:'gauge',entity:'sensor.bestaat_niet'}]}]};
  assert.match((await m.apply('ai-dashboard-beta',missing,{approveSha:sha(missing)})).refused,/ontbrekende entiteiten/);
  assert.equal((await m.apply('ai-dashboard-beta',missing,{approveSha:sha(missing),allowMissing:true})).applied,true,'bewust toestaan kan');
  await assert.rejects(m.apply('mijn-hoofd-dashboard',GOOD,{approveSha:sha(GOOD)}),/allowlist/);await assert.rejects(m.apply('lovelace',GOOD,{}),/ongeldige/);await assert.rejects(m.apply('../../etc',GOOD,{}),/ongeldige/);
  const off=setup({cfg:{applyEnabled:false}});assert.match((await off.m.apply('ai-dashboard-beta',GOOD,{approveSha:sha(GOOD)})).refused,/uitgeschakeld/);await assert.rejects(off.m.rollback('ai-dashboard-beta','20261220T100000Z-aaaaaaaaaaaa'),/uitgeschakeld/);
});
test('controle na schrijven: een backend die iets anders opslaat leidt tot automatisch herstel', async () => {
  const dir=tmp(),inner=new YamlFileBackend({dir});let mode='ok';
  const target={kind:'test',read:u=>inner.read(u),write:async(u,c)=>inner.write(u,mode==='corrupt'&&c.views[0].path==='energie'&&c.views[0].cards[0].content==='nieuw'?{views:[{path:'kapot',cards:[]}]}:c)};
  const {m}=setup({target});
  await m.apply('ai-dashboard-beta',GOOD,{approveSha:G.sha256(GOOD)});mode='corrupt';
  const nieuw={views:[{path:'energie',cards:[{type:'markdown',content:'nieuw'}]}]};
  await assert.rejects(m.apply('ai-dashboard-beta',nieuw,{approveSha:G.sha256(nieuw)}),/vorige configuratie is hersteld/);
  assert.equal(G.sha256(await inner.read('ai-dashboard-beta')),G.sha256(GOOD));
});
test('opdrachtroute: strikt schema; onbekende acties, velden en voorstelnamen (padtraversal) worden geweigerd', async () => {
  const {m,propose,dir}=setup();propose('voorstel.json',GOOD);fs.writeFileSync(path.join(dir,'geheim.json'),'{}');
  const run=c=>m.command({schema:'aio-dashboard-command/1',...c});
  assert.equal((await run({action:'list-dashboards'})).dashboards.length,1);assert.ok((await run({action:'list-entities'})).entities.includes('sensor.a'));
  const v=await run({action:'validate',proposal:'voorstel.json'});assert.deepEqual(v.errors,[]);assert.equal(v.sha256,G.sha256(GOOD));
  assert.ok((await run({action:'diff',dashboard:'ai-dashboard-beta',proposal:'voorstel.json'})).summary.added>0);
  for(const bad of [{action:'shell'},{action:'delete-dashboard',dashboard:'ai-dashboard-beta'},{action:'apply',dashboard:'ai-dashboard-beta',proposal:'../geheim.json'},{action:'apply',dashboard:'ai-dashboard-beta',proposal:'/etc/passwd'},{action:'validate',proposal:'a/b.json'},{action:'list-dashboards',extra:1},{action:'list-dashboards',commandId:'a b'}])
    await assert.rejects(run(bad),/niet toegestaan|onbekend|ongeldig|buiten/,JSON.stringify(bad));
  await assert.rejects(m.command({action:'list-dashboards'}),/schema/);await assert.rejects(m.command({schema:'x',action:'list-dashboards'}),/schema/);await assert.rejects(m.command(null),/object/);
  const out=await run({action:'apply',dashboard:'ai-dashboard-beta',proposal:'voorstel.json',approveSha:G.sha256(GOOD),commandId:'cmd-1'});assert.equal(out.applied,true);
  assert.deepEqual((await run({action:'list-backups',dashboard:'ai-dashboard-beta'})).backups,[]);
});
test('export van een ander dashboard is alleen-lezen; schrijven via de WebSocket-backend alleen naar de allowlist (echte WebSocket-server)', async () => {
  const s=await wsServer();
  try{
    const sock=await new HaSocket({url:s.url,token:'geheim-token'}).connect(),w=new WsBackend({socket:sock,allowWrite:['ai-dashboard-beta']});
    const dir=tmp(),cfg={allowedDashboards:['ai-dashboard-beta'],backupDir:path.join(dir,'b'),proposalsDir:dir,exportDir:path.join(dir,'e'),auditFile:path.join(dir,'a.jsonl'),statusFile:path.join(dir,'s.json'),applyEnabled:true};
    const m=new DashboardManager({reader:{list:()=>w.list(),states:()=>w.states(),read:u=>w.read(u)},target:w,cfg});
    const ex=await m.exportDashboard('andere-pagina');assert.equal(ex.views,1);assert.ok(fs.existsSync(path.join(dir,'e','andere-pagina.json')));
    await assert.rejects(w.write('andere-pagina',GOOD),/niet toegestaan/);assert.ok(!s.log.some(x=>x.type==='lovelace/config/save'&&x.url_path==='andere-pagina'));
    const r=await m.apply('ai-dashboard-beta',GOOD,{approveSha:G.sha256(GOOD)});assert.equal(r.applied,true);assert.match(r.backupId,/^\d{8}T/);assert.equal(G.sha256(s.dashboards['ai-dashboard-beta']),G.sha256(GOOD));
    assert.equal(s.dashboards['andere-pagina'].views.length,1,'het andere dashboard is niet gewijzigd');
    const rb=await m.rollback('ai-dashboard-beta',r.backupId);assert.equal(s.dashboards['ai-dashboard-beta'].views[0].path,'start');assert.ok(rb.restored);
    assert.ok(s.log.every(x=>['auth','get_states','lovelace/dashboards/list','lovelace/config','lovelace/config/save'].includes(x.type)));
    sock.close();
  }finally{s.close();}
});
test('tokenbestand: moet 0600 zijn en buiten een Git-werkmap staan; het token komt niet in een foutmelding', () => {
  const d=tmp(),f=path.join(d,'token');fs.writeFileSync(f,'  abc-token-123 \n',{mode:0o644});
  assert.throws(()=>readToken(f),/0600/);fs.chmodSync(f,0o600);assert.equal(readToken(f),'abc-token-123');
  const g=tmp();execSync('git init -q',{cwd:g});const inRepo=path.join(g,'token');fs.writeFileSync(inRepo,'t0k',{mode:0o600});assert.throws(()=>readToken(inRepo),e=>/Git-werkmap/.test(e.message)&&!e.message.includes('t0k'));
});
test('het prototype bevat geen terminaltoegang, geen schrijven naar .storage en geen servicecalls', () => {
  for(const f of fs.readdirSync(T).filter(x=>x.endsWith('.cjs'))){const t=fs.readFileSync(path.join(T,f),'utf8');
    assert.doesNotMatch(t,/child_process|\.storage|call_service|\/api\/services|exec\(|eval\(|new Function/,f);}
});
test('het startdashboard in de repository voldoet aan de regels', () => {
  const c=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../dashboards/ai-dashboard-beta/ai-dashboard-beta.json'),'utf8'));
  assert.deepEqual(G.validate(c).errors,[]);
});
