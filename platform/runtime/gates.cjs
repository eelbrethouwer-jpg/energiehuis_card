'use strict';
// Vertrouwde, commit- EN artifactgebonden vrijgave (PLATFORM-09/15). Staat in de platformdatabase, niet in het manifest, niet
// schrijfbaar voor agents. Een vrijgave geldt alleen voor de exacte commit én de sha256 van het daadwerkelijk geladen bestand.
const GATES=['review','consent','fieldValidation'];
const OK={review:'passed',consent:'granted',fieldValidation:'passed'};
const SHA=/^[0-9a-f]{64}$/;
class GateStore{
  constructor(db,clock=()=>Date.now()){
    this.db=db;this.clock=clock;
    db.exec('CREATE TABLE IF NOT EXISTS required(agentId TEXT PRIMARY KEY)');
    db.exec('CREATE TABLE IF NOT EXISTS gates3(agentId TEXT NOT NULL, commitSha TEXT NOT NULL, artifact TEXT NOT NULL, gate TEXT NOT NULL, value TEXT NOT NULL, grantedBy TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(agentId,commitSha,artifact,gate))');
  }
  grant(agentId,commit,gate,by,artifact){
    if(!GATES.includes(gate))throw Error('Onbekende gate');if(!/^[0-9a-f]{40}$/.test(commit||''))throw Error('Ongeldige commit');if(!SHA.test(artifact||''))throw Error('Ongeldige artifact-sha256');if(!by)throw Error('Wie geeft de vrijgave?');
    this.db.prepare('INSERT INTO gates3(agentId,commitSha,artifact,gate,value,grantedBy,at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(agentId,commitSha,artifact,gate) DO UPDATE SET value=excluded.value,grantedBy=excluded.grantedBy,at=excluded.at').run(agentId,commit,artifact,gate,OK[gate],by,this.clock());
  }
  revoke(agentId,commit,gate,artifact=null){if(artifact)this.db.prepare('DELETE FROM gates3 WHERE agentId=? AND commitSha=? AND gate=? AND artifact=?').run(agentId,commit,gate,artifact);else this.db.prepare('DELETE FROM gates3 WHERE agentId=? AND commitSha=? AND gate=?').run(agentId,commit,gate);}
  revokeAll(agentId){this.db.prepare('DELETE FROM gates3 WHERE agentId=?').run(agentId);}
  require(agentId){this.db.prepare('INSERT OR IGNORE INTO required(agentId) VALUES(?)').run(agentId);}
  has(agentId){return Boolean(this.db.prepare('SELECT 1 FROM required WHERE agentId=?').get(agentId)||this.db.prepare('SELECT 1 FROM gates3 WHERE agentId=?').get(agentId));}
  status(agentId,commit,artifact){
    const out={review:'pending',consent:'pending',fieldValidation:'pending'};
    for(const r of this.db.prepare('SELECT gate,value FROM gates3 WHERE agentId=? AND commitSha=? AND artifact=?').all(agentId,commit||'',artifact||''))if(OK[r.gate]===r.value)out[r.gate]=r.value;
    return out;
  }
  allPassed(agentId,commit,artifact){const s=this.status(agentId,commit,artifact);return GATES.every(g=>s[g]===OK[g]);}
}
module.exports={GateStore,GATES,OK};
