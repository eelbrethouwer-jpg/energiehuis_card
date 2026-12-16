'use strict';
// A2: de HA-leesproxy als enige houder van het HA-token. Alleen een nep-Home-Assistant op loopback en nep-tokens; geen echte HA.
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {createProxy,sha}=require('../platform/connectors/ha-read-proxy.cjs');
const {HomeAssistantReader}=require('../agent/lib.cjs');
const HA_TOKEN='HA-TOKEN-NIET-ECHT-aaaaaaaaaaaaaaaaaaaa',PROXY_TOKEN='PROXY-TOKEN-NIET-ECHT-bbbbbbbbbbbbbbbb';
const ALLOWED=['sensor.p1_vermogen','sensor.prijs'];
function fakeHa(over={}){
  const seen=[];
  const server=http.createServer((req,res)=>{
    seen.push({method:req.method,url:req.url,auth:req.headers.authorization});
    const path=req.url.split('?')[0];
    if(over.redirect){res.writeHead(307,{location:'http://127.0.0.1:1/api/services/switch/turn_off'});return res.end();}
    if(over.big){res.writeHead(200,{'content-type':'application/json'});return res.end('['+'0,'.repeat(9*1024*1024/2)+'0]');}
    if(path==='/api/states'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify([
      {entity_id:'sensor.p1_vermogen',state:'350',attributes:{unit_of_measurement:'W',friendly_name:'P1',latitude:52.1,longitude:5.1,entity_picture:'/api/camera_proxy/x'},last_updated:'2026-12-16T10:00:00Z'},
      {entity_id:'sensor.prijs',state:'0.21',attributes:{unit_of_measurement:'EUR/kWh',forecast:[{start:'2026-12-16T10:00:00Z',price:0.21}],access_token:'GEHEIM'},last_updated:'2026-12-16T10:00:00Z'},
      {entity_id:'lock.voordeur',state:'locked',attributes:{}},{entity_id:'person.eelco',state:'home',attributes:{latitude:52.1}}]));}
    if(/^\/api\/states\/sensor\.prijs$/.test(path)){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({entity_id:'sensor.prijs',state:'0.21',attributes:{unit_of_measurement:'EUR/kWh',token:'x'}}));}
    if(path.startsWith('/api/history/period')){res.writeHead(200,{'content-type':'application/json'});return res.end('[[]]');}
    res.writeHead(200,{'content-type':'application/json'});res.end('{"verrassing":true}');
  });
  return new Promise(r=>server.listen(0,'127.0.0.1',()=>r({server,seen,url:`http://127.0.0.1:${server.address().port}`})));
}
async function start(over){
  const ha=await fakeHa(over),logs=[];
  const proxy=createProxy({upstream:ha.url,token:HA_TOKEN,clients:{energy:{tokenSha256:sha(PROXY_TOKEN),entities:ALLOWED}},log:e=>logs.push(e)});
  await new Promise(r=>proxy.listen(0,'127.0.0.1',r));
  const url=`http://127.0.0.1:${proxy.address().port}`;
  const get=(p,{token=PROXY_TOKEN,method='GET',headers={}}={})=>fetch(url+p,{method,redirect:'manual',headers:{...(token?{authorization:'Bearer '+token}:{}),...headers}});
  return {ha,proxy,url,logs,get,stop:()=>{proxy.close();ha.server.close();}};
}
test('proxy: de agent-lezer krijgt alleen de toegestane entiteiten met gefilterde attributen; het HA-token blijft bij de proxy',async()=>{
  const t=await start();
  try{
    const map=await new HomeAssistantReader(t.url,PROXY_TOKEN).states(),rows=Array.isArray(map)?map:Object.values(map);
    assert.deepEqual(rows.map(r=>r.entity_id).sort(),[...ALLOWED].sort());
    const all=JSON.stringify(rows);
    for(const verboden of ['lock.voordeur','person.eelco','latitude','entity_picture','access_token','GEHEIM',HA_TOKEN])assert.ok(!all.includes(verboden),verboden);
    assert.ok(rows.find(r=>r.entity_id==='sensor.prijs').attributes.forecast,'prijsverwachting blijft');
    assert.ok(t.ha.seen.every(r=>r.auth==='Bearer '+HA_TOKEN),'upstream krijgt alleen het HA-token');
    assert.ok(!t.ha.seen.some(r=>String(r.auth).includes(PROXY_TOKEN)),'het proxytoken gaat nooit naar HA');
    const one=await (await t.get('/api/states/sensor.prijs')).json();assert.equal(one.attributes.token,undefined);assert.equal(one.attributes.unit_of_measurement,'EUR/kWh');
  }finally{t.stop();}
});
test('proxy: POST, PUT, PATCH, DELETE en HEAD worden geweigerd en bereiken Home Assistant nooit',async()=>{
  const t=await start();
  try{
    for(const m of ['POST','PUT','PATCH','DELETE','HEAD','OPTIONS']){const r=await t.get('/api/states',{method:m});assert.ok([405,403].includes(r.status),m+' '+r.status);}
    assert.equal(t.ha.seen.length,0);
  }finally{t.stop();}
});
test('proxy: onbekende routes, padtrucs en niet-toegestane entiteiten worden geweigerd',async()=>{
  const t=await start();
  try{
    for(const p of ['/api/services/switch/turn_off','/api/config','/api/error_log','/api/camera_proxy/camera.x','/api/states/lock.voordeur','/api/states/sensor.niet_toegestaan',
      '/api/states/../services/switch/turn_off','/api/states/%2e%2e/services/x','/api/states/sensor.prijs/../../services','/api/states/sensor.prijs%2f..%2fservices','/api//states','/api/states/',
      '/api/history/period/2026-12-16T00:00:00Z?filter_entity_id=lock.voordeur','/api/history/period/2026-12-16T00:00:00Z?filter_entity_id=sensor.prijs,lock.voordeur','/api/history/period/2026-12-16T00:00:00Z','/api/websocket','/api/template','/']){
      const r=await t.get(p);assert.ok(r.status>=400,`${p} → ${r.status}`);
    }
    assert.ok(!t.ha.seen.some(r=>/services|config|error_log|camera|lock\.|template/.test(r.url)),JSON.stringify(t.ha.seen));
    const long=await t.get('/api/states/sensor.prijs?'+'a'.repeat(3000));assert.equal(long.status,414);
  }finally{t.stop();}
});
test('proxy: querymanipulatie op de historie wordt ingeperkt (alleen vaste parameters naar HA)',async()=>{
  const t=await start();
  try{
    const r=await t.get('/api/history/period/2026-12-16T00:00:00Z?filter_entity_id=sensor.prijs&end_time=2026-12-16T12:00:00Z&significant_changes_only=0&evil=1&minimal_response=false');
    assert.equal(r.status,200);
    const up=t.ha.seen.at(-1).url;
    assert.match(up,/filter_entity_id=sensor\.prijs/);assert.doesNotMatch(up,/evil|significant_changes_only/);assert.match(up,/minimal_response=true/);
  }finally{t.stop();}
});
test('proxy: onbevoegde clients (geen, fout of ander token) krijgen 401 zonder dat HA wordt benaderd',async()=>{
  const t=await start();
  try{
    for(const token of [null,'fout','',HA_TOKEN]){const r=await t.get('/api/states',{token});assert.equal(r.status,401,String(token));}
    assert.equal(t.ha.seen.length,0);assert.ok(t.logs.some(l=>l.type==='denied'));
    assert.ok(!JSON.stringify(t.logs).includes(PROXY_TOKEN)&&!JSON.stringify(t.logs).includes(HA_TOKEN),'auditlog zonder geheimen');
  }finally{t.stop();}
});
test('proxy: een doorverwijzing van HA wordt niet gevolgd en niet doorgegeven (502, geen Location)',async()=>{
  const t=await start({redirect:true});
  try{const r=await t.get('/api/states');assert.equal(r.status,502);assert.equal(r.headers.get('location'),null);assert.equal(t.ha.seen.length,1);}finally{t.stop();}
});
test('proxy: een te groot antwoord wordt afgebroken (fail closed)',async()=>{
  const t=await start({big:true});
  try{const r=await t.get('/api/states');assert.equal(r.status,502);}finally{t.stop();}
});
test('proxy: zonder HA-token of zonder expliciete entiteitenlijst start de proxy niet',()=>{
  assert.throws(()=>createProxy({upstream:'http://127.0.0.1:1',token:'',clients:{a:{tokenSha256:sha('x'),entities:['sensor.a']}}}),/token/);
  assert.throws(()=>createProxy({upstream:'http://127.0.0.1:1',token:HA_TOKEN,clients:{a:{tokenSha256:sha('x'),entities:[]}}}),/allowlist/);
  assert.throws(()=>createProxy({upstream:'http://127.0.0.1:1',token:HA_TOKEN,clients:{a:{tokenSha256:sha('x'),entities:['sensor.*']}}}),/allowlist/);
  assert.throws(()=>createProxy({upstream:'http://127.0.0.1:1',token:HA_TOKEN,clients:{}}),/clients/);
});
// --- De service-entrypoint ---
function runner(cfg,{tokenMode=0o600,token=HA_TOKEN,env={}}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'proxy-')),cf=path.join(dir,'c.json'),tf=path.join(dir,'token');
  fs.writeFileSync(cf,JSON.stringify(cfg));fs.writeFileSync(tf,token,{mode:tokenMode});fs.chmodSync(tf,tokenMode);
  const child=spawn(process.execPath,[path.join(__dirname,'../platform/connectors/run-ha-read-proxy.cjs'),cf],{env:{PATH:process.env.PATH,HA_TOKEN_FILE:tf,...env}});
  let err='';child.stderr.on('data',d=>err+=d);
  return {child,err:()=>err,done:new Promise(r=>child.on('close',code=>r(code)))};
}
const base=(over={})=>({upstream:'http://127.0.0.1:9',listen:{host:'127.0.0.1',port:0},clients:{energy:{tokenSha256:sha(PROXY_TOKEN),entities:ALLOWED}},...over});
test('service: weigert te ruime token-rechten, niet-loopback zonder expliciete keuze, http buiten het privénetwerk en een lege allowlist',async()=>{
  for(const [cfg,opt,re] of [[base(),{tokenMode:0o644},/0600/],[base({listen:{host:'0.0.0.0',port:0}}),{},/loopback/],[base({upstream:'http://homeassistant.example.com:8123'}),{},/privéadres/],[base({clients:{energy:{tokenSha256:sha('x'),entities:[]}}}),{},/allowlist/],[base(),{token:'kort'},/geldig token/]]){
    const r=runner(cfg,opt);assert.equal(await r.done,2);assert.match(r.err(),re);assert.ok(!r.err().includes(HA_TOKEN));
  }
});
test('service: start op loopback, beantwoordt een toegestane aanvraag en logt zonder geheimen',async()=>{
  const ha=await fakeHa();
  const cfg=base({upstream:ha.url,listen:{host:'127.0.0.1',port:18766+Math.floor(Math.random()*500)}});
  const r=runner(cfg);
  try{
    await new Promise((res,rej)=>{const t=setTimeout(()=>rej(Error('geen start: '+r.err())),8000);const i=setInterval(()=>{if(/listening/.test(r.err())){clearTimeout(t);clearInterval(i);res();}},50);});
    const res=await fetch(`http://127.0.0.1:${cfg.listen.port}/api/states`,{headers:{authorization:'Bearer '+PROXY_TOKEN}});
    assert.equal(res.status,200);assert.equal((await res.json()).length,2);
    assert.equal((await fetch(`http://127.0.0.1:${cfg.listen.port}/api/states`,{method:'POST',headers:{authorization:'Bearer '+PROXY_TOKEN}})).status,405);
    assert.ok(!r.err().includes(HA_TOKEN)&&!r.err().includes(PROXY_TOKEN));
  }finally{r.child.kill('SIGTERM');await r.done;ha.server.close();}
});
