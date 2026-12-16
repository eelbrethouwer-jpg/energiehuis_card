'use strict';
// Duurzame opdrachtenwachtrij met statusmachine, lease + fencing en een hash-gekoppeld auditlogboek (node:sqlite, zoals gates.cjs).
// Geen netwerk, geen uitvoering: alleen administratie. De wachtrij vertrouwt de envelope niet: hij valideert en controleert de handtekening.
const crypto=require('node:crypto');
const fs=require('node:fs');
const {validate,verifySig,KINDS}=require('./job.cjs');
const TRANSITIONS=Object.freeze({
  proposed:['approved','rejected','cancelled','expired'],
  approved:['claimed','cancelled','expired'],
  claimed:['running','approved','failed','cancelled'],
  running:['reported','approved','failed','cancelled'],   // running → approved: uitsluitend via sweep() voor idempotente (alleen-lezen) soorten
 
  reported:['verified','failed','cancelled'],
  verified:[],rejected:[],failed:[],cancelled:[],expired:[]});
const FINAL=['verified','rejected','failed','cancelled','expired'];
class JobQueue{
  constructor(db,{key,owners=[],clock=()=>Date.now(),leaseMs=60000,maxRunning=1,maxAttempts=2,killSwitchFile=null}={}){
    if(!key)throw Error('sleutel vereist');
    Object.assign(this,{db,key,owners,clock,leaseMs,maxRunning,maxAttempts,killSwitchFile});
    db.exec('CREATE TABLE IF NOT EXISTS jobs(taskId TEXT PRIMARY KEY, nonce TEXT NOT NULL UNIQUE, state TEXT NOT NULL, envelope TEXT NOT NULL, approvedBy TEXT, leaseOwner TEXT, leaseUntil INTEGER, fence INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, result TEXT, reason TEXT, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL)');
    db.exec('CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, taskId TEXT, fromState TEXT, toState TEXT, actor TEXT NOT NULL, detail TEXT, prev TEXT NOT NULL, hash TEXT NOT NULL)');
  }
  #audit(taskId,from,to,actor,detail=''){
    const last=this.db.prepare('SELECT hash FROM audit ORDER BY id DESC LIMIT 1').get(),prev=last?.hash||'0'.repeat(64),at=this.clock();
    const hash=crypto.createHash('sha256').update([prev,at,taskId,from,to,actor,detail].join('|')).digest('hex');
    this.db.prepare('INSERT INTO audit(at,taskId,fromState,toState,actor,detail,prev,hash) VALUES(?,?,?,?,?,?,?,?)').run(at,taskId,from??'',to,actor,String(detail).slice(0,300),prev,hash);
  }
  verifyChain(){let prev='0'.repeat(64);for(const r of this.db.prepare('SELECT * FROM audit ORDER BY id').all()){
    const h=crypto.createHash('sha256').update([prev,r.at,r.taskId,r.fromState,r.toState,r.actor,r.detail].join('|')).digest('hex');
    if(r.prev!==prev||r.hash!==h)return {ok:false,brokenAt:r.id};prev=r.hash;}return {ok:true};}
  get(taskId){const r=this.db.prepare('SELECT * FROM jobs WHERE taskId=?').get(taskId);return r?{...r,envelope:JSON.parse(r.envelope),result:r.result?JSON.parse(r.result):null}:null;}
  #move(row,to,actor,detail='',fields={}){
    if(!TRANSITIONS[row.state]?.includes(to))throw Error(`Ongeldige overgang ${row.state} → ${to}`);
    const set={state:to,updatedAt:this.clock(),...fields},names=Object.keys(set);
    this.db.prepare(`UPDATE jobs SET ${names.map(n=>n+'=?').join(',')} WHERE taskId=?`).run(...names.map(n=>set[n]),row.taskId);
    this.#audit(row.taskId,row.state,to,actor,detail);
  }
  // Idempotent: dezelfde envelope opnieuw indienen geeft hetzelfde record; een andere inhoud onder dezelfde taskId of nonce wordt geweigerd.
  submit(envelope,actor){
    const v=validate(envelope,{now:this.clock()});if(!v.ok)throw Error('Afgewezen: '+v.message);
    if(!verifySig(envelope,this.key))throw Error('Afgewezen: ongeldige handtekening');
    const known=this.get(envelope.taskId);
    if(known){if(JSON.stringify(known.envelope)!==JSON.stringify(envelope))throw Error('Afgewezen: taskId bestaat met andere inhoud');return {taskId:known.taskId,state:known.state,duplicate:true};}
    if(this.db.prepare('SELECT 1 FROM jobs WHERE nonce=?').get(envelope.nonce))throw Error('Afgewezen: nonce al gebruikt (replay)');
    const now=this.clock();
    this.db.prepare('INSERT INTO jobs(taskId,nonce,state,envelope,createdAt,updatedAt) VALUES(?,?,?,?,?,?)').run(envelope.taskId,envelope.nonce,'proposed',JSON.stringify(envelope),now,now);
    this.#audit(envelope.taskId,'','proposed',actor,'ingediend');
    return {taskId:envelope.taskId,state:'proposed',duplicate:false};
  }
  approve(taskId,by){
    if(!this.owners.includes(by))throw Error('Alleen de eigenaar mag goedkeuren');
    const r=this.get(taskId);if(!r)throw Error('Onbekende taak');
    if(Date.parse(r.envelope.expiresAt)<=this.clock()){this.#move(r,'expired','systeem','verlopen vóór goedkeuring');throw Error('Taak is verlopen');}
    this.#move(r,'approved',by,'goedgekeurd',{approvedBy:by});
  }
  reject(taskId,by,why=''){if(!this.owners.includes(by))throw Error('Alleen de eigenaar mag afwijzen');this.#move(this.get(taskId)||(()=>{throw Error('Onbekende taak');})(),'rejected',by,why);}
  cancel(taskId,by){if(!this.owners.includes(by))throw Error('Alleen de eigenaar mag annuleren');const r=this.get(taskId);if(!r)throw Error('Onbekende taak');this.#move(r,'cancelled',by,'geannuleerd',{leaseOwner:null,leaseUntil:null,fence:r.fence+1});}
  killed(){return Boolean(this.killSwitchFile&&fs.existsSync(this.killSwitchFile));}
  // Een worker claimt de oudste goedgekeurde, niet-verlopen taak die bij zijn agent past. De fence loopt op: een oude lease kan nooit meer afronden.
  claim(workerId,agent){
    if(this.killed())return null;
    this.sweep();
    const running=this.db.prepare("SELECT COUNT(*) n FROM jobs WHERE state IN ('claimed','running')").get().n;
    if(running>=this.maxRunning)return null;
    const rows=this.db.prepare("SELECT * FROM jobs WHERE state='approved' ORDER BY createdAt, taskId").all();
    for(const row of rows){
      const env=JSON.parse(row.envelope);
      if(env.agent!==agent||!KINDS[env.kind]?.executable)continue;
      if(Date.parse(env.expiresAt)<=this.clock())continue;
      this.#move(row,'claimed',workerId,'geclaimd',{leaseOwner:workerId,leaseUntil:this.clock()+this.leaseMs,fence:row.fence+1,attempts:row.attempts+1});
      return {envelope:env,fence:row.fence+1,leaseUntil:this.clock()+this.leaseMs};
    }
    return null;
  }
  #holder(taskId,workerId,fence){
    const r=this.get(taskId);if(!r)throw Error('Onbekende taak');
    if(r.leaseOwner!==workerId||r.fence!==fence)throw Error('Verouderde lease (fence): resultaat geweigerd');
    if(!(r.leaseUntil>this.clock()))throw Error('Lease verlopen: resultaat geweigerd');
    return r;
  }
  start(taskId,workerId,fence){this.#move(this.#holder(taskId,workerId,fence),'running',workerId,'gestart');}
  heartbeat(taskId,workerId,fence){const r=this.#holder(taskId,workerId,fence);this.db.prepare('UPDATE jobs SET leaseUntil=? WHERE taskId=?').run(this.clock()+this.leaseMs,r.taskId);}
  report(taskId,workerId,fence,result){
    const r=this.#holder(taskId,workerId,fence);
    if(r.state!=='running')throw Error('Taak draait niet');
    const text=JSON.stringify(result);if(text.length>300*1024)throw Error('Resultaat te groot');
    this.#move(r,'reported',workerId,'resultaat ontvangen',{result:text,leaseOwner:null,leaseUntil:null});
  }
  fail(taskId,workerId,fence,why){const r=this.#holder(taskId,workerId,fence);this.#move(r,'failed',workerId,why,{reason:String(why).slice(0,200),leaseOwner:null,leaseUntil:null});}
  // Onafhankelijke controle (Quality/Codex/eigenaar) na het resultaat.
  verify(taskId,by,ok,note=''){const r=this.get(taskId);if(!r)throw Error('Onbekende taak');if(by===r.leaseOwner)throw Error('De uitvoerder mag zijn eigen resultaat niet verifiëren');
    this.#move(r,ok?'verified':'failed',by,note,ok?{}:{reason:String(note).slice(0,200)});}
  // Verlopen goedkeuring/aanvraag → expired. Verlopen lease: alleen herhalen als de soort idempotent is (alleen-lezen) en er pogingen over zijn; anders failed.
  sweep(){
    const now=this.clock();
    for(const r of this.db.prepare("SELECT * FROM jobs WHERE state IN ('proposed','approved')").all().map(x=>this.get(x.taskId)))
      if(Date.parse(r.envelope.expiresAt)<=now)this.#move(r,'expired','systeem','verlopen');
    for(const r of this.db.prepare("SELECT * FROM jobs WHERE state IN ('claimed','running') AND leaseUntil<?").all(now).map(x=>this.get(x.taskId))){
      const again=r.state==='claimed'||(KINDS[r.envelope.kind]?.executable&&r.envelope.kind==='readonly-inspect');
      if(again&&r.attempts<this.maxAttempts)this.#move(r,'approved','systeem','lease verlopen, opnieuw aangeboden',{leaseOwner:null,leaseUntil:null,fence:r.fence+1});
      else this.#move(r,'failed','systeem','lease verlopen',{reason:'lease_expired',leaseOwner:null,leaseUntil:null,fence:r.fence+1});
    }
  }
}
module.exports={JobQueue,TRANSITIONS,FINAL};
