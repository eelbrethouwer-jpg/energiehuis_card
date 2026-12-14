'use strict';
// Gezaghebbend eigenaarschapsregister met fencing (docs/platform/FENCING.md). SQLite (node:sqlite, experimenteel in Node 22).
// RC2: (a) exclusieve proceslock: één Ownership per register tegelijk; (b) scheiding tussen eerste claim, herstart en
// expliciete overdracht (geen stille overname); (c) quarantaine bij kloon, klok terug, herstelmarkering of een externe
// getuige die nieuwer is dan het register (snapshot-terugzet); (d) fencing bij alle schrijfacties via verify().
const {DatabaseSync}=require('node:sqlite');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {acquire}=require('../../agent/core/lock.cjs');
const sha=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
class FencedError extends Error{constructor(message){super(message);this.name='FencedError';this.status=409;}}
const MARKER='RESTORED.marker';
class Ownership{
  // witnessFile: bestand op een ANDERE schijf dan de VM-schijf (NAS/USB), zodat een VM-snapshot-terugzet niet ook de getuige terugzet.
  constructor(file,{instanceId,clock=()=>Date.now(),dataDir=null,witnessFile=null}){
    this.lock=acquire(file+'.runtime.lock');      // gooit ELOCKED bij een tweede supervisor op dit register
    this.file=file;this.db=new DatabaseSync(file);this.clock=clock;this.instanceId=instanceId;this.dataDir=dataDir;this.witnessFile=witnessFile;this.reasons=[];
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS ownership(agentId TEXT PRIMARY KEY, owner TEXT NOT NULL, epoch INTEGER NOT NULL, fenceHash TEXT NOT NULL, state TEXT NOT NULL, since INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    const known=this.#meta('instanceId'),last=Number(this.#meta('lastSeen')||0);
    if(known!==null&&known!==instanceId)this.reasons.push('instance');
    if(last>0&&this.clock()<last-60000)this.reasons.push('clock');
    if(dataDir&&fs.existsSync(path.join(dataDir,MARKER)))this.reasons.push('restore');
    const w=this.#readWitness();
    if(w&&(w.maxEpoch>this.#maxEpoch()||w.lastSeen>last+60000))this.reasons.push('witness');   // register is ouder dan de getuige: snapshot-terugzet
    if(witnessFile&&!w&&known!==null)this.reasons.push('witness-missing');                    // getuige verdwenen na eerdere installatie
    if(known===null)this.#set('instanceId',instanceId);
    if(!this.reasons.length)this.touch();
  }
  get quarantined(){return this.reasons.length>0;}
  #meta(k){const r=this.db.prepare('SELECT v FROM meta WHERE k=?').get(k);return r?r.v:null;}
  #set(k,v){this.db.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,String(v));}
  #maxEpoch(){return this.db.prepare('SELECT COALESCE(MAX(epoch),0) m FROM ownership').get().m;}
  #readWitness(){if(!this.witnessFile)return null;try{return JSON.parse(fs.readFileSync(this.witnessFile,'utf8'));}catch{return null;}}
  #writeWitness(){if(!this.witnessFile)return;const tmp=this.witnessFile+'.tmp';fs.mkdirSync(path.dirname(this.witnessFile),{recursive:true});fs.writeFileSync(tmp,JSON.stringify({lastSeen:this.clock(),maxEpoch:this.#maxEpoch(),instanceId:this.instanceId}),{mode:0o600});fs.renameSync(tmp,this.witnessFile);}
  touch(){if(this.quarantined)return;this.#set('lastSeen',this.clock());this.#writeWitness();}
  get(agentId){return this.db.prepare('SELECT * FROM ownership WHERE agentId=?').get(agentId)||null;}
  list(){return this.db.prepare('SELECT agentId,owner,epoch,state,since FROM ownership ORDER BY agentId').all();}
  #guard(){if(this.quarantined)throw new FencedError('Platform in quarantaine ('+this.reasons.join(', ')+'): eigenaar moet het gezaghebbende platform bevestigen');}
  #write(agentId,owner,epoch,state){
    const fence=crypto.randomBytes(32).toString('hex');
    this.db.prepare('INSERT INTO ownership(agentId,owner,epoch,fenceHash,state,since) VALUES(?,?,?,?,?,?) ON CONFLICT(agentId) DO UPDATE SET owner=excluded.owner,epoch=excluded.epoch,fenceHash=excluded.fenceHash,state=excluded.state,since=excluded.since').run(agentId,owner,epoch,sha(fence),state,this.clock());
    this.touch();return {agentId,owner,epoch,fence};
  }
  #tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r;}catch(e){try{this.db.exec('ROLLBACK');}catch{}throw e;}}
  // Eerste claim: alleen als de agent nog geen eigenaar heeft. Overschrijft nooit.
  claim(agentId){this.#guard();return this.#tx(()=>{if(this.get(agentId))throw new FencedError('Agent heeft al een eigenaar: gebruik restart of een expliciete overdracht');return this.#write(agentId,'platform',1,'owned');});}
  // Herstart van het eigen proces: alleen de huidige platform-eigenaar, nieuwe epoch en fence (een oud proces is daarmee ongeldig).
  restart(agentId){this.#guard();return this.#tx(()=>{const c=this.get(agentId);if(!c||c.owner!=='platform'||c.state!=='owned')throw new FencedError('Herstart alleen voor een platform-eigen agent (niet bij overdracht of externe eigenaar)');return this.#write(agentId,'platform',c.epoch+1,'owned');});}
  beginHandover(agentId){this.#guard();this.#tx(()=>{const c=this.get(agentId);if(!c)throw new FencedError('Onbekende agent');this.db.prepare("UPDATE ownership SET state='handing_over' WHERE agentId=?").run(agentId);});}
  cancelHandover(agentId){this.db.prepare("UPDATE ownership SET state='owned' WHERE agentId=? AND state='handing_over'").run(agentId);}
  // Voltooide overdracht naar een nieuwe eigenaar ('platform' of 'external:<naam>'); vereist beginHandover en expliciete bevestiging.
  completeHandover(agentId,newOwner,{ownerConfirmed=false,checkpointOk=false}={}){
    this.#guard();
    return this.#tx(()=>{const c=this.get(agentId);if(!c||c.state!=='handing_over')throw new FencedError('Geen overdracht gestart');if(!ownerConfirmed||!checkpointOk)throw new FencedError('Overdracht vraagt bevestiging van de eigenaar en een geslaagd checkpoint');
      return this.#write(agentId,newOwner,c.epoch+1,newOwner==='platform'?'owned':'owned');});
  }
  // Resource-side fencing: elke schrijfactie draagt (epoch, fence); oudere epoch of verkeerde fence wordt geweigerd.
  verify(agentId,epoch,fence){
    if(this.quarantined)throw new FencedError('Platform in quarantaine');
    const c=this.get(agentId);
    if(!c||c.state!=='owned'||c.owner!=='platform')throw new FencedError('Agent is niet platform-eigen');
    if(c.epoch!==epoch||c.fenceHash!==sha(fence))throw new FencedError('Verouderde of ongeldige fencing-token');
    return true;
  }
  // Na bevestiging door de eigenaar (kloon, terugzet, restore): alle fences ingetrokken, epochs omhoog, markering weg.
  confirmAuthoritative({by}={}){
    if(!by)throw new FencedError('Wie bevestigt?');
    this.#tx(()=>{
      this.db.prepare("UPDATE ownership SET epoch=epoch+1, fenceHash='revoked', state='owned'").run();
      this.#set('instanceId',this.instanceId);this.#set('lastSeen',this.clock());this.#set('confirmedBy',by);
    });
    if(this.dataDir)fs.rmSync(path.join(this.dataDir,MARKER),{force:true});
    this.reasons=[];this.#writeWitness();
  }
  close(){try{this.db.close();}catch{}this.lock?.release?.();}
}
module.exports={Ownership,FencedError,MARKER};
