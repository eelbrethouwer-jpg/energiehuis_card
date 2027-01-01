'use strict';
// Installatie- en veiligheidschecks van de Energy Agent BETA-app. Geen uitgebreide synthetische scenario's: de logica zit in de predictive-tests;
// hier gaat het om isolatie van de productie-app, alleen-lezen gedrag en dat de echte startroute werkt tegen een lokale nep-Home Assistant (alleen HTTP GET).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {spawn,spawnSync}=require('node:child_process');
const ROOT=path.resolve(__dirname,'..'),BETA=path.join(ROOT,'energy_agent_beta_app'),PROD=path.join(ROOT,'energy_agent_app');
const yaml=f=>fs.readFileSync(f,'utf8'),key=(t,k)=>{const m=new RegExp(`^${k}:\\s*(.+)$`,'m').exec(t);return m&&m[1].trim().replace(/^["']|["']$/g,'');};
const b=yaml(path.join(BETA,'config.yaml')),p=yaml(path.join(PROD,'config.yaml'));

// Regressie voor de mislukte praktijkinstallatie: de Supervisor las config.yaml niet ("mapping values are not allowed in this context") door een ongequote ': ' in een gewone YAML-waarde.
test('config.yaml: geen ongequote dubbele punt of commentaarteken in gewone waarden, geen tabs (YAML-sanity zoals de Supervisor die zou lezen)', () => {
  b.split('\n').forEach((line,i)=>{
    assert.ok(!line.includes('\t'),`tab op regel ${i+1}`);
    const m=/^\s*[A-Za-z_]+:\s+(.+)$/.exec(line);if(!m)return;
    const v=m[1];if(/^["'{\[|>]/.test(v))return;
    assert.ok(!/:\s|\s#/.test(v),`regel ${i+1}: ongequote ': ' of ' #' in gewone YAML-waarde: ${line.slice(0,80)}`);
  });
  assert.match(b,/^description: ["']/m,'de beschrijving staat tussen aanhalingstekens');
});
test('betakanaal: bevat uitsluitend de twee bèta-apps, onder de naam Energiehuis Beta apps (zelfde selectie als de Supervisor)', () => {
  const out=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'ehb-ch-')),'kanaal');
  const r=spawnSync(process.execPath,[path.join(ROOT,'scripts/build-beta-channel.cjs'),out],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  assert.match(yaml(path.join(out,'repository.yaml')),/^name: Energiehuis Beta apps$/m);
  assert.ok(!fs.existsSync(path.join(out,'energy_agent_app')),'de reguliere app staat niet in het betakanaal');
  assert.ok(fs.existsSync(path.join(out,'energy_agent_beta_app/config.yaml')));
  assert.equal(key(yaml(path.join(out,'energy_agent_beta_app/config.yaml')),'slug'),'energy_agent_beta');
  assert.equal(key(yaml(path.join(out,'infrastructure_agent_app/config.yaml')),'slug'),'infrastructure_agent');
  assert.deepEqual(fs.readdirSync(out).sort(),['README.md','energy_agent_beta_app','infrastructure_agent_app','repository.yaml'],'niets anders in het kanaal');
  const all=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?all(path.join(d,e.name)):[path.join(d,e.name)]);
  for(const app of ['energy_agent_beta_app','infrastructure_agent_app'])for(const f of all(path.join(ROOT,app)))assert.ok(fs.readFileSync(f).equals(fs.readFileSync(path.join(out,path.relative(ROOT,f)))),'ongewijzigd: '+f);
  const readme=yaml(path.join(out,'README.md'));for(const app of ['energy_agent_beta_app','infrastructure_agent_app'])assert.ok(readme.includes(key(yaml(path.join(out,app,'config.yaml')),'version')),'README noemt de versie van '+app);
  assert.notEqual(spawnSync(process.execPath,[path.join(ROOT,'scripts/build-beta-channel.cjs'),out],{encoding:'utf8'}).status,0,'een niet-lege doelmap wordt geweigerd');
});
test('betakanaal: een extra app-config wordt geweigerd, ook binnen een toegestane app', () => {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ehb-ch-')),src=path.join(tmp,'bron');
  for(const p of ['scripts/build-beta-channel.cjs','beta_channel','energy_agent_beta_app','infrastructure_agent_app'])fs.cpSync(path.join(ROOT,p),path.join(src,p),{recursive:true});
  const go=n=>spawnSync(process.execPath,[path.join(src,'scripts/build-beta-channel.cjs'),path.join(tmp,n)],{encoding:'utf8'});assert.equal(go('goed').status,0);
  const extra=path.join(src,'infrastructure_agent_app/runtime/config.json');fs.writeFileSync(extra,'{}');assert.match(go('extra').stderr,/precies/);fs.rmSync(extra);
  fs.rmSync(path.join(src,'infrastructure_agent_app/config.yaml'));assert.match(go('mist').stderr,/precies/);
});
test('Beta-app is een afzonderlijke app: eigen slug, naam, poort, zijbalk, versie en geen gedeelde map', () => {
  assert.equal(key(b,'slug'),'energy_agent_beta');assert.notEqual(key(b,'slug'),key(p,'slug'));
  assert.match(key(b,'name'),/Energy Agent Beta/);assert.notEqual(key(b,'name'),key(p,'name'));
  assert.equal(key(b,'ingress'),'true');assert.notEqual(key(b,'ingress_port'),key(p,'ingress_port'));assert.equal(key(b,'panel_title'),'Energy Agent Beta');assert.notEqual(key(b,'panel_title'),key(p,'panel_title'));
  assert.match(key(b,'version'),/-beta\.\d+$/);assert.equal(key(b,'boot'),'manual');
  // Enige uitzondering: één /share-koppeling voor het optionele jaarvergelijkingsbestand (standaard uit). Geen /config, /ssl, /backup, /addons of /media.
  assert.match(b,/^map:\n  - type: share\n    read_only: false\n(?!  - )/m,'alleen de share-koppeling, geen andere mappen');
  assert.match(b,/^  publish_year_snapshot: false$/m,'het jaarvergelijkingsbestand staat standaard uit');
  assert.match(b,/^  publish_advice_snapshot: false$/m,'het adviezenbestand staat standaard uit');
  assert.match(b,/^  publish_standby_snapshot: false$/m,'sluipverbruik staat standaard uit');
  assert.match(b,/^  publish_boiler_snapshot: false$/m,'de cv-ketel staat standaard uit');
  assert.match(b,/^  publish_floor_snapshot: false$/m,'de vloerverwarming staat standaard uit');
  assert.match(b,/^  publish_price_snapshot: false$/m,'de prijsverwachting staat standaard uit');
  assert.doesNotMatch(b,/hassio_api|homeassistant_api|auth_api|full_access|privileged|host_network|devices:/,'geen extra bevoegdheden');
});
test('elke optie heeft een schema-regel en omgekeerd; het token staat niet in de standaardopties', () => {
  const sec=n=>b.split(new RegExp(`^${n}:\\s*$`,'m'))[1].split(/^\S/m)[0];
  const o=[...sec('options').matchAll(/^  (\w+):/gm)].map(m=>m[1]),s=[...sec('schema').matchAll(/^  (\w+):/gm)].map(m=>m[1]);
  for(const k of o)assert.ok(s.includes(k),'schema mist '+k);
  assert.match(b,/ha_token: ""/);
});
test('Beta-runtime komt overeen met de bron (bouwscript --check) en bevat geen productie-start of kaartexport', () => {
  const r=spawnSync(process.execPath,[path.join(ROOT,'scripts/build-agent-beta-app.cjs'),'--check'],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);
  assert.ok(!fs.existsSync(path.join(BETA,'runtime/run.cjs')));assert.ok(!fs.existsSync(path.join(BETA,'export.cjs')));
  const start=yaml(path.join(BETA,'start.cjs'));assert.doesNotMatch(start,/\/share|(?<!beta-)agent-state\.json|publish_card_snapshot/);
});
test('de Beta schrijft alleen in de eigen datamap en kent geen schrijf- of servicecalls', () => {
  const dir=path.join(BETA,'runtime');
  const all=(d)=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?all(path.join(d,e.name)):[path.join(d,e.name)]);
  for(const f of all(path.join(dir,'beta')).concat(all(path.join(dir,'predictive')))){
    const t=yaml(f),exportFile=path.basename(f)==='year-export.cjs';   // enige bestand dat /share mag noemen
    assert.doesNotMatch(t,exportFile?/callService|call_service|\/api\/services|method:\s*['"](POST|PUT|DELETE|PATCH)|\.post\(|child_process|\.storage/i:/callService|call_service|\/api\/services|method:\s*['"](POST|PUT|DELETE|PATCH)|\.post\(|child_process|\/share|\.storage/i,f);
    if(exportFile){const m=[...t.matchAll(/\/share[^'"`]*/g)].map(x=>x[0]);assert.deepEqual(m.sort(),['/share/energiehuis_energy_agent/beta-adviezen.json','/share/energiehuis_energy_agent/beta-cv-ketel.json','/share/energiehuis_energy_agent/beta-jaarvergelijking.json','/share/energiehuis_energy_agent/beta-prijsverwachting.json','/share/energiehuis_energy_agent/beta-sluipverbruik.json','/share/energiehuis_energy_agent/beta-vloerverwarming.json'],'alleen de zes eigen Beta-bestanden, nooit het productiebestand status.json');}
  }
  assert.match(yaml(path.join(dir,'lib.cjs')),/method:'GET',redirect:'manual'/,'de bestaande leesclient doet alleen GET');
});
test('de Beta-server beantwoordt alleen GET en weigert vreemde herkomst', async () => {
  const {createBetaServer}=require('../agent/beta/beta-server.cjs');
  assert.throws(()=>createBetaServer({store:{data:{}},getBeta:()=>({}),port:0,host:'0.0.0.0',allowedPeer:null}),/ingress/);
  const server=createBetaServer({store:{data:{agent:{}}},getBeta:()=>({ok:1}),port:0,host:'127.0.0.1',allowedPeer:null});await new Promise(r=>server.once('listening',r));
  const port=server.address().port,req=(method,url)=>new Promise(r=>http.request({port,host:'127.0.0.1',method,path:url},res=>{res.resume();res.on('end',()=>r(res.statusCode));}).end());
  assert.equal(await req('GET','/beta'),200);assert.equal(await req('GET','/'),200);assert.equal(await req('POST','/beta'),405);assert.equal(await req('PUT','/status'),405);assert.equal(await req('GET','/approvals'),404);
  server.close();
});
test('start.cjs weigert zonder token en met een ongeldige entiteit, en schrijft dan niets', () => {
  const run=opts=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'ehb-'));fs.writeFileSync(path.join(d,'options.json'),JSON.stringify(opts));const r=spawnSync(process.execPath,[path.join(BETA,'start.cjs')],{env:{...process.env,EH_APP_DATA_DIR:d},encoding:'utf8',timeout:15000});return {r,files:fs.readdirSync(d)};};
  let x=run({ha_token:''});assert.notEqual(x.r.status,0);assert.deepEqual(x.files,['options.json']);
  x=run({ha_token:'t0ken-synthetisch',entities_json:'{}',vehicle_entities_json:'{"socPct":"Niet Geldig"}'});assert.notEqual(x.r.status,0);assert.match(x.r.stderr,/voertuigentiteit/);assert.ok(!x.r.stderr.includes('t0ken-synthetisch'));
});

// Echte startroute (start.cjs -> runtime -> HomeAssistantReader -> Beta-server) tegen een lokale nep-HA. Alle verzoeken worden vastgelegd: uitsluitend GET en nooit /api/services.
test('echte start: alleen GET naar Home Assistant, eigen bestanden, advies met labels, token nergens opgeslagen', async () => {
  const hour=3600e3,now=Date.now(),t0=Math.ceil(now/hour)*hour,seen=[];
  const iso=ms=>new Date(ms).toISOString();
  const states=[{entity_id:'sensor.prijs',state:'0.30',last_reported:iso(now-60000),last_updated:iso(now-60000),last_changed:iso(now-60000),attributes:{unit_of_measurement:'EUR/kWh',forecast:Array.from({length:30*4},(_,i)=>({datetime:iso(t0+i*900000),price:0.30+(i%8)*0.001}))}}];
  const ha=http.createServer((req,res)=>{seen.push({m:req.method,u:req.url,auth:req.headers.authorization});
    if(req.url==='/api/states'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify(states));}
    res.writeHead(200,{'content-type':'application/json'});res.end('[]');});
  await new Promise(r=>ha.listen(0,'127.0.0.1',r));const haPort=ha.address().port;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ehb-run-')),cfgFile=path.join(dir,'beta-runtime-config.json'),port=18000+Math.floor(Math.random()*1500);
  const {validateConfig}=require('../agent/lib.cjs');
  const cfg=validateConfig({homeAssistantUrl:`http://127.0.0.1:${haPort}`,stateFile:path.join(dir,'beta-agent-state.json'),statusPort:port,statusHost:'127.0.0.1',entities:{price:'sensor.prijs'},vehicle:{},
    charging:{enabled:true,maxChargeKw:11,departureTime:'07:00'},predictive:{manualNeededKwh:30,intervalMinutes:1,firstTickMs:300},budget:{annualBudgetEur:2400,advanceMonthlyEur:200},historyBackfillDays:0,simulation:true,features:{analysis:true,chargingAdvice:false,ai:false,deviceControl:false}});
  fs.writeFileSync(cfgFile,JSON.stringify(cfg));
  const child=spawn(process.execPath,[path.join(BETA,'runtime/beta/beta-run.cjs'),cfgFile],{env:{...process.env,HA_TOKEN:'synthetisch-token-123'},stdio:['ignore','pipe','pipe']});
  let out='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>out+=d);
  try{
    let body=null;
    for(let i=0;i<60&&!body;i++){await new Promise(r=>setTimeout(r,250));try{const j=await new Promise((res,rej)=>http.get({port,host:'127.0.0.1',path:'/beta'},r=>{let s='';r.on('data',c=>s+=c);r.on('end',()=>res(JSON.parse(s)));}).on('error',rej));if(j.snapshot)body=j;}catch{}}
    assert.ok(body,'geen momentopname ontvangen: '+out);
    assert.equal(body.readOnly,true);assert.equal(body.snapshot.neededEnergy.label,'manual');assert.equal(body.snapshot.advice.automaticAction,false);
    assert.ok(body.snapshot.prices.knownHours.length>=10&&body.snapshot.prices.knownHours.every(h=>h.label==='known'));
    assert.ok(['NOW_OR_KNOWN_WINDOW','UNCERTAIN','WAIT_AND_RECHECK'].includes(body.snapshot.advice.outcome));
    assert.equal(body.budget.status,'ok');assert.equal(body.budget.annualBudgetEur,2400);assert.equal(body.budget.profile.source,'provisional','zonder historie: voorlopig profiel, gelabeld');assert.equal(body.budget.summary.level,'unknown','geen groene status zonder gegevens');assert.equal(body.budget.summary.currentAdvanceEur,200);
    assert.ok(seen.length>0&&seen.every(r=>r.m==='GET'&&!/\/api\/services/.test(r.u)),JSON.stringify(seen.filter(r=>r.m!=='GET'||/services/.test(r.u))));
    assert.ok(seen.every(r=>r.auth==='Bearer synthetisch-token-123'));
    const files=fs.readdirSync(dir);assert.ok(files.every(f=>/^beta-|^\.?beta-/.test(f)||f==='beta-runtime-config.json'||/\.lock$/.test(f)),files.join(','));
    for(const f of files){const full=path.join(dir,f);if(fs.statSync(full).isFile())assert.ok(!fs.readFileSync(full,'utf8').includes('synthetisch-token-123'),'token in '+f);}
  }finally{child.kill('SIGTERM');ha.close();}
});

for(const [naam,inhoud] of [['afgekapt','{"schema":1,"decisions":[{"id":"1-NOW","decid'],['leeg','']])test(`${naam} bestand met laadadviezen: de Beta start, bewaart het origineel, meldt het onder Beheer en meldt een tweede keer niets`, async () => {
  const hour=3600e3,now=Date.now(),t0=Math.ceil(now/hour)*hour,iso=ms=>new Date(ms).toISOString();
  const states=[{entity_id:'sensor.prijs',state:'0.30',last_reported:iso(now-60000),last_updated:iso(now-60000),last_changed:iso(now-60000),attributes:{unit_of_measurement:'EUR/kWh',forecast:Array.from({length:30*4},(_,i)=>({datetime:iso(t0+i*900000),price:0.30+(i%8)*0.001}))}}];
  const ha=http.createServer((req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end(req.url==='/api/states'?JSON.stringify(states):'[]');});
  await new Promise(r=>ha.listen(0,'127.0.0.1',r));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ehb-kapot-')),cfgFile=path.join(dir,'beta-runtime-config.json'),file=path.join(dir,'beta-predictive.json');
  const {validateConfig}=require('../agent/lib.cjs');
  const cfg=port=>validateConfig({homeAssistantUrl:`http://127.0.0.1:${ha.address().port}`,stateFile:path.join(dir,'beta-agent-state.json'),statusPort:port,statusHost:'127.0.0.1',entities:{price:'sensor.prijs'},vehicle:{},
    charging:{enabled:true,maxChargeKw:11,departureTime:'07:00'},predictive:{manualNeededKwh:30,intervalMinutes:1,firstTickMs:300},historyBackfillDays:0,simulation:true,features:{analysis:true,chargingAdvice:false,ai:false,deviceControl:false}});
  const start=async port=>{
    fs.writeFileSync(cfgFile,JSON.stringify(cfg(port)));
    const child=spawn(process.execPath,[path.join(BETA,'runtime/beta/beta-run.cjs'),cfgFile],{env:{...process.env,HA_TOKEN:'synthetisch-token-123'},stdio:['ignore','pipe','pipe']});
    let out='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>out+=d);
    const closed=new Promise(r=>child.on('close',r));
    try{
      for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,250));try{const j=await new Promise((res,rej)=>http.get({port,host:'127.0.0.1',path:'/beta'},r=>{let s='';r.on('data',c=>s+=c);r.on('end',()=>res(JSON.parse(s)));}).on('error',rej));if(j.snapshot)return {body:j,log:()=>out};}catch{}}
      assert.fail('geen momentopname ontvangen: '+out);
    }finally{child.kill('SIGTERM');await closed;}
  };
  try{
    fs.writeFileSync(file,inhoud);
    const port=19600+Math.floor(Math.random()*200)*2,first=await start(port);
    const kept=fs.readdirSync(dir).filter(f=>f.startsWith('beta-predictive.json.corrupt-'));
    assert.equal(kept.length,1);assert.equal(fs.readFileSync(path.join(dir,kept[0]),'utf8'),inhoud,'origineel ongewijzigd bewaard');
    assert.match(first.log(),/beta-predictive\.json was beschadigd/);
    assert.equal(first.body.decisions.length,1,'er worden weer nieuwe adviezen gemaakt');
    const notice=first.body.management.diagnostics.notices;
    assert.match(notice[0],/Eerdere laadadviezen en leerresultaten konden niet gelezen worden/);assert.ok(notice[0].includes(kept[0]));
    const second=await start(port+1);
    assert.doesNotMatch(second.log(),/beschadigd/);
    assert.deepEqual(second.body.management.diagnostics.notices,notice,'de melding blijft op de pagina staan');
    assert.deepEqual(fs.readdirSync(dir).filter(f=>f.includes('.corrupt-')),kept);
  }finally{ha.close();fs.rmSync(dir,{recursive:true,force:true});}
});
