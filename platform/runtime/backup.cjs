'use strict';
// Consistente en veilige back-up (PLATFORM-11/13; docs/platform/BACKUPS.md).
// Maken: onderhoudsmodus (quiesce) verplicht · alleen toegestane agentmappen en extensies (allowlist) · geen symlinks ·
// alle bestandslocks tegelijk vast tijdens het kopiëren (globaal consistent) · SQLite via checkpoint + VACUUM INTO ·
// begrensde aantallen en groottes · versleuteling met `age` (geen eigen cryptografie) · nooit geheimen.
// Herstellen: archieflijst wordt gecontroleerd VÓÓR uitpakken · veilige extractie in een lege map · manifest en hashes ·
// en een duurzame herstelmarkering waardoor de supervisor niets start tot de eigenaar bevestigt.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {acquire}=require('../../agent/core/lock.cjs');
const {MARKER}=require('./ownership.cjs');
const LIMITS={maxFiles:5000,maxFileBytes:64*1048576,maxTotalBytes:1024*1048576};
const ALLOWED_EXT=/\.(json|jsonl)$/i;
const SECRET_FILE=/(^|[\\/])(secrets?|certs?|tokens?)([\\/]|$)|\.(pem|key|p12|pfx)$|runtime-config\.json$/i;
const SQLITE_FILE=/\.(db|sqlite3?|db-wal|db-shm|sqlite-wal|sqlite-shm)$/i;
const MANIFEST_PATH=/^(data\/[a-z0-9-]{1,32}\/[A-Za-z0-9._-]{1,100}(\/[A-Za-z0-9._-]{1,100}){0,4}|sqlite\/[A-Za-z0-9._-]{1,100})$/;
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
function walk(dir,base,out=[]){
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
    const p=path.join(dir,e.name);
    if(e.isSymbolicLink())throw Error('Symlink in de gegevensmap geweigerd: '+path.relative(base,p));
    if(e.isDirectory())walk(p,base,out);else if(e.isFile())out.push(path.relative(base,p));
  }
  return out;
}
async function createBackup({dataDir,agents,sqliteFiles=[],target,instanceId,coreVersions={},recipient=null,unencrypted=false,quiesce,limits={},clock=()=>Date.now()}){
  const L={...LIMITS,...limits};
  if(!recipient&&!unencrypted)throw Error('Versleuteling vereist: geef een age-ontvanger op (of unencrypted voor tests)');
  if(typeof quiesce!=='function')throw Error('Onderhoudsmodus (quiesce) vereist: agents moeten eerst stilgelegd zijn voor een consistente back-up');
  if(!Array.isArray(agents)||!agents.every(a=>/^[a-z0-9-]{1,32}$/.test(a)))throw Error('agents: expliciete allowlist van agentmappen vereist');
  const release=await quiesce();
  const stage=fs.mkdtempSync(path.join(path.dirname(target),'.stage-'));
  const locks=[];
  try{
    const selected=[];
    for(const agent of agents){
      const root=path.join(dataDir,agent);if(!fs.existsSync(root))continue;
      for(const rel of walk(root,dataDir)){
        const inside=rel.split(path.sep).slice(1).join('/');
        if(SECRET_FILE.test(rel)||/\.(tmp|lock|txn)$/i.test(rel)||SQLITE_FILE.test(rel)||!ALLOWED_EXT.test(rel))continue;   // allowlist: alleen .json/.jsonl, nooit geheimen, sqlite apart
        if(!MANIFEST_PATH.test('data/'+rel.split(path.sep).join('/')))throw Error('Padnaam niet toegestaan in back-up: '+rel);
        selected.push({rel,inside});
      }
    }
    selected.sort((a,b)=>a.rel.localeCompare(b.rel));
    if(selected.length+sqliteFiles.length>L.maxFiles)throw Error('Te veel bestanden voor een back-up');
    // Alle bestandslocks tegelijk (vaste volgorde) → één globaal consistente momentopname van alle JSON-geheugens.
    for(const f of selected){const lockFile=path.join(dataDir,f.rel)+'.txn';locks.push(acquire(lockFile,{timeoutMs:5000}));}
    const files=[];let total=0;
    for(const f of selected){
      const src=path.join(dataDir,f.rel),st=fs.lstatSync(src);
      if(!st.isFile())throw Error('Geen gewoon bestand: '+f.rel);if(st.size>L.maxFileBytes)throw Error('Bestand te groot: '+f.rel);total+=st.size;if(total>L.maxTotalBytes)throw Error('Back-up te groot');
      const dst=path.join(stage,'data',f.rel);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.copyFileSync(src,dst);
      files.push({path:'data/'+f.rel.split(path.sep).join('/'),sha256:sha(fs.readFileSync(dst))});
    }
    for(const db of sqliteFiles){
      const name=path.basename(db);if(!/^[A-Za-z0-9._-]{1,100}$/.test(name)||fs.lstatSync(db).isSymbolicLink())throw Error('SQLite-bestand niet toegestaan: '+name);
      const dst=path.join(stage,'sqlite',name);fs.mkdirSync(path.dirname(dst),{recursive:true});
      const conn=new DatabaseSync(db);conn.exec('PRAGMA wal_checkpoint(TRUNCATE)');conn.exec(`VACUUM INTO '${dst.replace(/'/g,"''")}'`);conn.close();
      const check=new DatabaseSync(dst);const ok=check.prepare('PRAGMA integrity_check').get().integrity_check==='ok';check.close();
      if(!ok)throw Error('integrity_check mislukt voor '+name);
      files.push({path:'sqlite/'+name,sha256:sha(fs.readFileSync(dst))});
    }
    const manifest={schema:1,createdAt:new Date(clock()).toISOString(),instanceId,coreVersions,files};
    fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(manifest,null,2));
    const tar=path.join(path.dirname(target),path.basename(target)+'.tar');
    const packed=spawnSync('tar',['-cf',tar,'-C',stage,'--owner=0','--group=0','--numeric-owner','.']);if(packed.status!==0)throw Error('tar mislukt');
    if(recipient){const enc=spawnSync('age',['-r',recipient,'-o',target,tar]);fs.rmSync(tar,{force:true});if(enc.status!==0)throw Error('versleutelen met age mislukt: '+String(enc.stderr||enc.error||'').slice(0,200));}
    else fs.renameSync(tar,target);
    return {target,files:files.length,encrypted:Boolean(recipient)};
  }finally{
    for(const l of locks)l.release();
    fs.rmSync(stage,{recursive:true,force:true});
    try{await release?.();}catch{}
  }
}
// Lijst van het archief controleren VÓÓR uitpakken: alleen gewone bestanden/mappen, geen absolute of ..-paden, begrensd.
function inspectArchive(tarFile,L=LIMITS){
  const r=spawnSync('tar',['-tvf',tarFile],{encoding:'utf8',maxBuffer:64<<20});
  if(r.status!==0)throw Error('archief onleesbaar (versleuteld? eerst ontsleutelen)');
  const lines=r.stdout.split('\n').filter(Boolean);
  if(lines.length>L.maxFiles+50)throw Error('archief bevat te veel items');
  let total=0;
  for(const line of lines){
    const m=/^(.)\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+(.*)$/.exec(line);if(!m)throw Error('archiefregel onbegrijpelijk');
    const [,type,size,name]=m;
    if(!['-','d'].includes(type))throw Error('archief bevat een link of speciaal bestand: '+name);
    const clean=name.replace(/^\.\//,'');
    if(name.startsWith('/')||clean.split('/').includes('..')||/[\0\\]/.test(name))throw Error('onveilig pad in archief: '+name);
    total+=Number(size);if(total>L.maxTotalBytes+1048576)throw Error('archief te groot');
  }
  return {entries:lines.length,bytes:total};
}
// Herstellen in een LEGE doelmap, met duurzame herstelmarkering. Overschrijft nooit bestaande gegevens.
function verifyBackup({archive,into,identity=null,limits={}}){
  const L={...LIMITS,...limits};
  if(fs.existsSync(into)&&fs.readdirSync(into).length)throw Error('Doelmap is niet leeg: herstel overschrijft nooit bestaande gegevens');
  fs.mkdirSync(into,{recursive:true});
  let tar=archive,temp=null;
  try{
    if(identity){temp=path.join(path.dirname(into),'.dec-'+crypto.randomBytes(4).toString('hex')+'.tar');const d=spawnSync('age',['-d','-i',identity,'-o',temp,archive]);if(d.status!==0)throw Error('ontsleutelen met age mislukt');tar=temp;}
    inspectArchive(tar,L);
    const x=spawnSync('tar',['-xf',tar,'-C',into,'--no-same-owner','--no-same-permissions']);if(x.status!==0)throw Error('uitpakken mislukt');
    const mf=path.join(into,'manifest.json'),st=fs.lstatSync(mf);if(!st.isFile())throw Error('manifest ontbreekt');
    const manifest=JSON.parse(fs.readFileSync(mf,'utf8'));
    if(manifest.schema!==1)throw Error('Onbekend back-upschema: niet aangeraakt');
    const problems=[];
    if(!Array.isArray(manifest.files)||manifest.files.length>L.maxFiles)throw Error('manifest: onredelijk aantal bestanden');
    const listed=new Set();
    for(const f of manifest.files){
      if(!f||typeof f.path!=='string'||!MANIFEST_PATH.test(f.path)||!/^[0-9a-f]{64}$/.test(f.sha256||'')){problems.push('ongeldig manifestitem');continue;}
      listed.add(f.path);const p=path.join(into,f.path);
      const lst=fs.existsSync(p)?fs.lstatSync(p):null;
      if(!lst){problems.push('ontbreekt: '+f.path);continue;}
      if(!lst.isFile()){problems.push('geen gewoon bestand: '+f.path);continue;}
      if(sha(fs.readFileSync(p))!==f.sha256)problems.push('hash klopt niet: '+f.path);
      if(f.path.startsWith('sqlite/')){const c=new DatabaseSync(p);if(c.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')problems.push('integriteit: '+f.path);c.close();}
    }
    for(const rel of walk(into,into)){const r=rel.split(path.sep).join('/');if(r!=='manifest.json'&&!listed.has(r))problems.push('niet in manifest: '+r);}
    // Duurzame technische quarantaine: zonder bevestiging van de eigenaar start de supervisor niets uit deze map.
    fs.writeFileSync(path.join(into,MARKER),JSON.stringify({restoredAt:new Date().toISOString(),sourceInstanceId:manifest.instanceId||null,manifestSha256:sha(fs.readFileSync(mf)),requires:'bevestiging door de eigenaar; tokens en fences intrekken'},null,2),{mode:0o600});
    return {ok:problems.length===0,problems,manifest,restoredInQuarantine:true,marker:path.join(into,MARKER)};
  }finally{if(temp)fs.rmSync(temp,{force:true});}
}
module.exports={createBackup,verifyBackup,inspectArchive,SECRET_FILE,LIMITS};
