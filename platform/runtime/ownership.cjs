'use strict';
// Gezaghebbend eigenaarschapsregister met fencing (docs/platform/FENCING.md), RC3.
// Eén bron van waarheid per agent: een monotone epoch. Een externe getuige (op een andere schijf/NAS, niet in de VM-snapshot)
// bewaakt per agent de hoogste epoch en één lopende runtime (runId): een terugzet van één agent, een tweede runtime met dezelfde
// instanceId of het verlies van de getuige tijdens het draaien zet het platform direct in quarantaine.
const {DatabaseSync}=require('node:sqlite');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {acquire}=require('../../agent/core/lock.cjs');
const sha=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
class FencedError extends Error{constructor(message){super(message);this.name='FencedError';this.status=409;}}
const MARKER='RESTORED.marker';
const SHA256=/^[0-9a-f]{64}$/;
class Ownership{
  // dataDir is verplicht (herstelmarkering); alleen {fixtureMode:true} (tests/demo) mag zonder.
  constructor(file,{instanceId,clock=()=>Date.now(),dataDir=null,witnessFile=null,fixtureMode=false}){
    if(!dataDir&&!fixtureMode)throw new Error('dataDir is verplicht (herstelmarkering); zonder dataDir kan een herstel niet worden herkend');
    this.lock=acquire(file+'.runtime.lock');
    this.file=file;this.db=new DatabaseSync(file);this.clock=clock;this.instanceId=instanceId;this.dataDir=dataDir;this.witnessFile=witnessFile;this.reasons=[];this.runId=crypto.randomBytes(12).toString('hex');
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS ownership(agentId TEXT PRIMARY KEY, owner TEXT NOT NULL, epoch INTEGER NOT NULL, fenceHash TEXT NOT NULL, state TEXT NOT NULL, since INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    const known=this.#meta('instanceId'),last=Number(this.#meta('lastSeen')||0);
    if(known!==null&&known!==instanceId)this.#reason('instance');
    if(last>0&&this.clock()<last-60000)this.#reason('clock');
    if(dataDir&&fs.existsSync(path.join(dataDir,MARKER)))this.#reason('restore');
    const w=this.#readWitness();
    if(w){
      if(this.#behind(w))this.#reason('witness-epoch');
      if(w.lastSeen>last+60000)this.#reason('witness');
    }else if(witnessFile&&known!==null)this.#reason('witness-missing');
    if(known===null)this.#set('instanceId',instanceId);
    if(!this.reasons.length)this.touch();
  }
  get quarantined(){return this.reasons.length>0;}
  get hasWitness(){return Boolean(this.witnessFile);}
  #reason(r){if(!this.reasons.includes(r))this.reasons.push(r);}
  #meta(k){const r=this.db.prepare('SELECT v FROM meta WHERE k=?').get(k);return r?r.v:null;}
  #set(k,v){this.db.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,String(v));}
  #epochs(){return Object.fromEntries(this.db.prepare('SELECT agentId,epoch FROM ownership').all().map(r=>[r.agentId,r.epoch]));}
  #behind(w){const mine=this.#epochs();return Object.entries(w.epochs||{}).some(([a,e])=>(mine[a]||0)<e);}
  #readWitness(){if(!this.witnessFile)return null;try{const w=JSON.parse(fs.readFileSync(this.witnessFile,'utf8'));return w&&typeof w==='object'?w:null;}catch{return null;}}
  #writeWitness(){if(!this.witnessFile)return;const tmp=this.witnessFile+'.tmp';fs.mkdirSync(path.dirname(this.witnessFile),{recursive:true});this.leased=true;fs.writeFileSync(tmp,JSON.stringify({runId:this.runId,lastSeen:this.clock(),epochs:this.#epochs(),instanceId:this.instanceId}),{mode:0o600});fs.renameSync(tmp,this.witnessFile);}
  // Elke hartslag: de getuige opnieuw lezen. Verlies, een andere runtime (runId) of een hogere epoch = direct quarantaine.
  check(){
    if(!this.witnessFile||this.quarantined||!this.leased)return;     // pas na de eerste eigen lease is een ontbrekende getuige 'verloren'
    const w=this.#readWitness();
    if(!w){this.#reason('witness-lost');return;}
    if(w.runId!==this.runId)this.#reason('witness-other-runtime');
    if(this.#behind(w))this.#reason('witness-epoch');
  }
  touch(){this.check();if(this.quarantined)return;this.#set('lastSeen',this.clock());this.#writeWitness();}
  get(agentId){return this.db.prepare('SELECT * FROM ownership WHERE agentId=?').get(agentId)||null;}
  list(){return this.db.prepare('SELECT agentId,owner,epoch,state,since FROM ownership ORDER BY agentId').all();}
  #guard(){this.check();if(this.quarantined)throw new FencedError('Platform in quarantaine ('+this.reasons.join(', ')+'): eigenaar moet het gezaghebbende platform bevestigen');}
  #write(agentId,owner,epoch,state){
    const fence=crypto.randomBytes(32).toString('hex');
    this.db.prepare('INSERT INTO ownership(agentId,owner,epoch,fenceHash,state,since) VALUES(?,?,?,?,?,?) ON CONFLICT(agentId) DO UPDATE SET owner=excluded.owner,epoch=excluded.epoch,fenceHash=excluded.fenceHash,state=excluded.state,since=excluded.since').run(agentId,owner,epoch,sha(fence),state,this.clock());
    this.touch();return {agentId,owner,epoch,fence};
  }
  #tx(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r;}catch(e){try{this.db.exec('ROLLBACK');}catch{}throw e;}}
  claim(agentId){this.#guard();return this.#tx(()=>{if(this.get(agentId))throw new FencedError('Agent heeft al een eigenaar: gebruik restart of een expliciete overdracht');return this.#write(agentId,'platform',1,'owned');});}
  restart(agentId){this.#guard();return this.#tx(()=>{const c=this.get(agentId);if(!c||c.owner!=='platform'||c.state!=='owned')throw new FencedError('Herstart alleen voor een platform-eigen agent (niet bij overdracht of externe eigenaar)');return this.#write(agentId,'platform',c.epoch+1,'owned');});}
  beginHandover(agentId){this.#guard();this.#tx(()=>{const c=this.get(agentId);if(!c)throw new FencedError('Onbekende agent');this.db.prepare("UPDATE ownership SET state='handing_over' WHERE agentId=?").run(agentId);});}
  cancelHandover(agentId){this.db.prepare("UPDATE ownership SET state='owned' WHERE agentId=? AND state='handing_over'").run(agentId);}
  // De overdracht vraagt een checkpoint-hash en het bewijs dat het proces gestopt is (door de supervisor, niet door de aanroeper te beweren).
  completeHandover(agentId,newOwner,{ownerConfirmed=false,checkpointSha256=null,agentStopped=false}={}){
    this.#guard();
    return this.#tx(()=>{const c=this.get(agentId);if(!c||c.state!=='handing_over')throw new FencedError('Geen overdracht gestart');
      if(ownerConfirmed!==true)throw new FencedError('Overdracht vraagt bevestiging van de eigenaar');
      if(!SHA256.test(checkpointSha256||''))throw new FencedError('Overdracht vraagt een checkpoint (sha256 van het geheugen)');
      if(agentStopped!==true)throw new FencedError('Overdracht vraagt het bewijs dat het proces gestopt is (supervisor.handover)');
      return this.#write(agentId,newOwner,c.epoch+1,'owned');});
  }
  verify(agentId,epoch,fence){
    this.check();
    if(this.quarantined)throw new FencedError('Platform in quarantaine');
    const c=this.get(agentId);
    if(!c||c.state!=='owned'||c.owner!=='platform')throw new FencedError('Agent is niet platform-eigen');
    if(c.epoch!==epoch||c.fenceHash!==sha(fence))throw new FencedError('Verouderde of ongeldige fencing-token');
    return true;
  }
  // Alleen een geldig, VOLLEDIG geverifieerd herstel (of een kloon/terugzet) kan worden bevestigd. Oude vrijgaven worden ingetrokken
  // en alle fences vernieuwd; tokens/certificaten moeten opnieuw worden uitgegeven.
  confirmAuthoritative({by}={}){
    if(!by)throw new FencedError('Wie bevestigt?');
    const mark=this.dataDir?path.join(this.dataDir,MARKER):null;
    if(mark&&fs.existsSync(mark)){
      let m=null;try{m=JSON.parse(fs.readFileSync(mark,'utf8'));}catch{}
      if(!m||m.verified!==true)throw new FencedError('Herstel is niet (volledig) geverifieerd: bevestigen geweigerd; herstel opnieuw of verwijder de map');
    }
    this.#tx(()=>{
      this.db.prepare("UPDATE ownership SET epoch=epoch+1, fenceHash='revoked', state='owned'").run();
      try{this.db.exec('DELETE FROM gates3');}catch{}
      this.#set('instanceId',this.instanceId);this.#set('lastSeen',this.clock());this.#set('confirmedBy',by);this.#set('credentialsMustBeReissued','1');
    });
    if(mark)fs.rmSync(mark,{force:true});
    this.reasons=[];this.runId=crypto.randomBytes(12).toString('hex');this.#writeWitness();
  }
  close(){try{this.db.close();}catch{}this.lock?.release?.();}
}
module.exports={Ownership,FencedError,MARKER};
