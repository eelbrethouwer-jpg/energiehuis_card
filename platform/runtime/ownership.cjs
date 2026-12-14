'use strict';
// Gezaghebbend eigenaarschapsregister met fencing (zie docs/platform/FENCING.md). SQLite (node:sqlite, experimenteel in Node 22).
const {DatabaseSync}=require('node:sqlite');
const crypto=require('node:crypto');
const sha=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
class FencedError extends Error{constructor(message){super(message);this.name='FencedError';this.status=409;}}
class Ownership{
  constructor(file,{instanceId,clock=()=>Date.now()}){
    this.db=new DatabaseSync(file);this.clock=clock;this.instanceId=instanceId;
    this.db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS ownership(agentId TEXT PRIMARY KEY, owner TEXT NOT NULL, epoch INTEGER NOT NULL, fenceHash TEXT NOT NULL, state TEXT NOT NULL, since INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);`);
    const known=this.#meta('instanceId'),last=Number(this.#meta('lastSeen')||0);
    // Een gewijzigde instantie-identiteit (kloon/restore) of een klok die terugliep = quarantaine tot de eigenaar bevestigt.
    this.quarantined=(known!==null&&known!==instanceId)||(last>0&&this.clock()<last-60000);
    if(known===null)this.#set('instanceId',instanceId);
    this.touch();
  }
  #meta(k){const r=this.db.prepare('SELECT v FROM meta WHERE k=?').get(k);return r?r.v:null;}
  #set(k,v){this.db.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,String(v));}
  touch(){this.#set('lastSeen',this.clock());}
  get(agentId){return this.db.prepare('SELECT * FROM ownership WHERE agentId=?').get(agentId)||null;}
  list(){return this.db.prepare('SELECT agentId,owner,epoch,state,since FROM ownership ORDER BY agentId').all();}
  // Eerste registratie of overdracht: levert het fencing-token (alleen nu zichtbaar; opgeslagen als hash).
  acquire(agentId,owner='platform'){
    if(this.quarantined)throw new FencedError('Platform in quarantaine: eigenaar moet het gezaghebbende platform bevestigen');
    this.db.exec('BEGIN IMMEDIATE');
    try{
      const cur=this.get(agentId),epoch=cur?cur.epoch+1:1,fence=crypto.randomBytes(32).toString('hex');
      if(cur&&cur.state==='handing_over'&&owner===cur.owner)throw new FencedError('Overdracht loopt: voltooi of annuleer eerst');
      this.db.prepare('INSERT INTO ownership(agentId,owner,epoch,fenceHash,state,since) VALUES(?,?,?,?,?,?) ON CONFLICT(agentId) DO UPDATE SET owner=excluded.owner,epoch=excluded.epoch,fenceHash=excluded.fenceHash,state=excluded.state,since=excluded.since')
        .run(agentId,owner,epoch,sha(fence),'owned',this.clock());
      this.db.exec('COMMIT');return {agentId,owner,epoch,fence};
    }catch(e){try{this.db.exec('ROLLBACK');}catch{}throw e;}
  }
  beginHandover(agentId){const c=this.get(agentId);if(!c)throw new FencedError('Onbekende agent');this.db.prepare("UPDATE ownership SET state='handing_over' WHERE agentId=?").run(agentId);}
  cancelHandover(agentId){this.db.prepare("UPDATE ownership SET state='owned' WHERE agentId=? AND state='handing_over'").run(agentId);}
  // Resource-side fencing: elke schrijfactie draagt (epoch, fence); oudere epoch of verkeerde fence wordt geweigerd.
  verify(agentId,epoch,fence){
    if(this.quarantined)throw new FencedError('Platform in quarantaine');
    const c=this.get(agentId);
    if(!c||c.state!=='owned'||c.owner!=='platform')throw new FencedError('Agent is niet platform-eigen');
    if(c.epoch!==epoch||c.fenceHash!==sha(fence))throw new FencedError('Verouderde of ongeldige fencing-token');
    return true;
  }
  // Na bevestiging door de eigenaar: kwarantaine opheffen met een nieuwe epoch voor alle agents.
  confirmAuthoritative(){
    this.db.exec('BEGIN IMMEDIATE');
    this.db.prepare("UPDATE ownership SET epoch=epoch+1, fenceHash='revoked', state='owned'").run();
    this.#set('instanceId',this.instanceId);this.#set('lastSeen',this.clock());this.db.exec('COMMIT');this.quarantined=false;
  }
  close(){this.db.close();}
}
module.exports={Ownership,FencedError};
