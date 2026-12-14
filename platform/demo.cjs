'use strict';
// Lokale demo van het Control Center met FICTIEVE agents en voorbeeldgegevens (nooit echte productiestatus).
//   node platform/demo.cjs [poort]
// Alleen op 127.0.0.1. De demo-authenticatie is bewust nep (rol eigenaar) en bestaat alleen hier.
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {Ownership}=require('./runtime/ownership.cjs');
const {Supervisor}=require('./runtime/supervisor.cjs');
const {GateStore}=require('./runtime/gates.cjs');
const {CentralLog}=require('./runtime/logs.cjs');
const {validateManifest}=require('./runtime/manifest.cjs');
const {createApi}=require('./api/server.cjs');
const M=require('./fixtures/manifests.cjs');
function startDemo({port=0,quarantine=false}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cc-demo-'));
  if(quarantine)new Ownership(path.join(dir,'own.db'),{instanceId:'vm-A',dataDir:dir}).close();
  const own=new Ownership(path.join(dir,'own.db'),{instanceId:quarantine?'vm-B':'vm-A',dataDir:dir});
  const log=new CentralLog(path.join(dir,'platform.jsonl'));
  const gates=new GateStore(own.db);
  gates.require('demo-review');gates.require('demo-consent');gates.grant('demo-consent',M.FAKE_COMMIT,'review','demo');
  gates.require('demo-praktijk');gates.grant('demo-praktijk',M.FAKE_COMMIT,'review','demo');gates.grant('demo-praktijk',M.FAKE_COMMIT,'consent','demo');
  const sup=new Supervisor({ownership:own,gates,log,root:__dirname,baseDelayMs:50,maxCrashes:2,allowFixtures:true});
  for(const m of Object.values(M).filter(x=>x&&x.source==='fixture')){sup.register(validateManifest(m).manifest);sup.start(m.id);}
  const fx=(items,extra={})=>async()=>({source:'fixture',items,...extra});
  const providers={
    approvals:fx([{title:'Voorbeeldvoorstel: laadmoment verschuiven',agent:'Demo-agent',status:'Wacht op beoordeling',note:'Voorbeeldgegevens'}]),
    activity:fx([{agent:'Demo-agent',title:'Analyse afgerond (voorbeeld)',at:new Date(Date.now()-600000).toISOString()}]),
    planning:fx([{agent:'Demo-agent',next:'over 14 min',every:'15 min'}]),
    versions:fx([{agent:'Energy Agent',version:'0.2.2',note:'Voorbeeld: update beschikbaar na review'}]),
    backups:fx([{title:'Laatste back-up (voorbeeld)',note:'Geen echte back-up gemaakt'}]),
    'ai-usage':fx([{title:'AI uit',note:'Standaard geen AI en € 0; voorbeeldregel'}])
  };
  // Demo-authenticatie: nep en uitsluitend voor loopback; alleen met fictieve agents.
  const csrf=require('node:crypto').randomBytes(24).toString('hex');
  const loop=a=>a==='127.0.0.1'||a==='::1'||a==='::ffff:127.0.0.1';
  const auth=req=>loop(req.socket.remoteAddress)?{role:'eigenaar',csrf,reconfirmedAt:Date.now()}:null;
  const server=createApi({supervisor:sup,log,auth,providers});
  return new Promise(resolve=>server.listen(port,'127.0.0.1',()=>resolve({server,port:server.address().port,sup,own,csrf,async close(){server.close();await sup.stopAll();own.close();fs.rmSync(dir,{recursive:true,force:true});}})));
}
if(require.main===module)startDemo({port:Number(process.argv[2]||8480)}).then(d=>console.log(`Control Center demo (testdata) op http://127.0.0.1:${d.port}/`));
module.exports={startDemo};
