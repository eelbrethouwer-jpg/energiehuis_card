'use strict';
// Entrypoint van de HA-leesproxy als afzonderlijke service (eigen identiteit; enige houder van het Home Assistant-token).
//   node run-ha-read-proxy.cjs <config.json>
// Config: {"upstream":"https://ha.lan:8123","listen":{"host":"127.0.0.1","port":8766},"clients":{"energy":{"tokenSha256":"<64 hex>","entities":["sensor.x"],"attributes":[...]}}}
// Het HA-token komt UITSLUITEND uit het bestand in $HA_TOKEN_FILE (bij systemd: $CREDENTIALS_DIRECTORY/ha-token). Nooit uit de configuratie, nooit gelogd.
// TLS: certificaten worden gevalideerd (Node-standaard); een eigen CA via NODE_EXTRA_CA_CERTS. Validatie wordt nergens uitgezet.
const fs=require('node:fs');
const path=require('node:path');
const {createProxy,validateClients}=require('./ha-read-proxy.cjs');
function fail(msg){console.error('ha-read-proxy: '+msg);process.exit(2);}
const cfgPath=process.argv[2];if(!cfgPath)fail('Gebruik: run-ha-read-proxy.cjs <config.json>');
let cfg;try{cfg=JSON.parse(fs.readFileSync(cfgPath,'utf8'));}catch{fail('configuratie onleesbaar of geen JSON');}
const tokenFile=process.env.HA_TOKEN_FILE||(process.env.CREDENTIALS_DIRECTORY?path.join(process.env.CREDENTIALS_DIRECTORY,'ha-token'):'');
if(!tokenFile)fail('HA_TOKEN_FILE of een systemd-credential "ha-token" is verplicht');
const st=fs.statSync(tokenFile);
if(!process.env.CREDENTIALS_DIRECTORY&&(st.mode&0o077)!==0)fail('tokenbestand moet 0600 of 0400 zijn (geen groep/wereld-toegang)');
const token=fs.readFileSync(tokenFile,'utf8').trim();
if(!/^[\x21-\x7e]{20,}$/.test(token))fail('tokenbestand bevat geen geldig token');
let up;try{up=new URL(cfg.upstream);}catch{fail('upstream is geen geldige URL');}
if(!['https:','http:'].includes(up.protocol)||up.username||up.password||up.search||up.hash)fail('upstream: alleen http(s) zonder inloggegevens, query of fragment');
if(up.protocol==='http:'&&!/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|localhost$)/.test(up.hostname))fail('upstream: http alleen op een privéadres; gebruik anders https');
try{validateClients(cfg.clients);}catch(e){fail(e.message);}
const host=cfg.listen?.host||'127.0.0.1',port=cfg.listen?.port||8766;
if(!['127.0.0.1','::1'].includes(host)&&!cfg.listen?.allowNonLoopback)fail('luisteradres: alleen loopback, tenzij listen.allowNonLoopback expliciet true is (dan firewall per client-IP)');
// Auditlog: alleen type, client-id, pad en status; geen tokens, geen query's, geen antwoorden.
const log=e=>process.stderr.write(JSON.stringify({at:new Date().toISOString(),...Object.fromEntries(Object.entries(e).filter(([k])=>['type','agent','method','path','status','reason','cmd'].includes(k)).map(([k,v])=>[k,String(v).slice(0,120)]))})+'\n');
const proxy=createProxy({upstream:cfg.upstream,token,clients:cfg.clients,log});
proxy.maxHeadersCount=40;proxy.headersTimeout=10000;proxy.requestTimeout=20000;
proxy.on('error',e=>{console.error('ha-read-proxy: '+e.message);process.exit(1);});
proxy.listen(port,host,()=>process.stderr.write(JSON.stringify({at:new Date().toISOString(),type:'listening',reason:`${host}:${port}`})+'\n'));
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>proxy.close(()=>process.exit(0)));
