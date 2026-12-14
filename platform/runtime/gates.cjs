'use strict';
// Vertrouwde, commitgebonden vrijgave (PLATFORM-09). Staat in de platformdatabase (niet in het manifest, niet schrijfbaar voor
// agents). Een vrijgave geldt alleen voor de exacte commit waarvoor ze is gegeven; een andere commit begint weer op 'pending'.
const GATES=['review','consent','fieldValidation'];
const OK={review:'passed',consent:'granted',fieldValidation:'passed'};
class GateStore{
  constructor(db,clock=()=>Date.now()){
    this.db=db;this.clock=clock;
    db.exec('CREATE TABLE IF NOT EXISTS required(agentId TEXT PRIMARY KEY)');
    db.exec('CREATE TABLE IF NOT EXISTS gates(agentId TEXT NOT NULL, commitSha TEXT NOT NULL, gate TEXT NOT NULL, value TEXT NOT NULL, grantedBy TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(agentId,commitSha,gate))');
  }
  // Alleen aan te roepen vanuit een geauthenticeerde eigenaaractie (API met herbevestiging), nooit vanuit een agent of manifest.
  grant(agentId,commit,gate,by){
    if(!GATES.includes(gate))throw Error('Onbekende gate');if(!/^[0-9a-f]{40}$/.test(commit||''))throw Error('Ongeldige commit');if(!by)throw Error('Wie geeft de vrijgave?');
    this.db.prepare('INSERT INTO gates(agentId,commitSha,gate,value,grantedBy,at) VALUES(?,?,?,?,?,?) ON CONFLICT(agentId,commitSha,gate) DO UPDATE SET value=excluded.value,grantedBy=excluded.grantedBy,at=excluded.at').run(agentId,commit,gate,OK[gate],by,this.clock());
  }
  revoke(agentId,commit,gate){this.db.prepare('DELETE FROM gates WHERE agentId=? AND commitSha=? AND gate=?').run(agentId,commit,gate);}
  // Een agent (ook een fixture) kan vrijgave verplicht stellen; live agents hebben haar altijd nodig.
  require(agentId){this.db.prepare('INSERT OR IGNORE INTO required(agentId) VALUES(?)').run(agentId);}
  has(agentId){return Boolean(this.db.prepare('SELECT 1 FROM required WHERE agentId=?').get(agentId)||this.db.prepare('SELECT 1 FROM gates WHERE agentId=?').get(agentId));}
  status(agentId,commit){
    const out={review:'pending',consent:'pending',fieldValidation:'pending'};
    for(const r of this.db.prepare('SELECT gate,value FROM gates WHERE agentId=? AND commitSha=?').all(agentId,commit||''))if(OK[r.gate]===r.value)out[r.gate]=r.value;
    return out;
  }
  allPassed(agentId,commit){const s=this.status(agentId,commit);return GATES.every(g=>s[g]===OK[g]);}
}
module.exports={GateStore,GATES,OK};
