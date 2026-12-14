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
  // Onderhoudsprotocol: quiesce() stopt de agents (bewezen) en geeft een release-functie terug; die wordt ALTIJD aangeroepen, ook bij
  // een fout in de staging of bij het schrijven van het archief.
  let release=null,stage=null;const locks=[];
  try{
    release=await quiesce();
    if(typeof release!=='function')throw Error('quiesce moet een release-functie teruggeven');
    stage=fs.mkdtempSync(path.join(path.dirname(target),'.stage-'));
    const selected=[];
    for(const agent of agents){
      const root=path.join(dataDir,agent);if(!fs.existsSync(root))continue;
      for(const rel of walk(root,dataDir)){
        if(SECRET_FILE.test(rel)||/\.(tmp|lock|txn)$/i.test(rel)||SQLITE_FILE.test(rel)||!ALLOWED_EXT.test(rel))continue;
        if(!MANIFEST_PATH.test('data/'+rel.split(path.sep).join('/')))throw Error('Padnaam niet toegestaan in back-up: '+rel);
        selected.push({rel});
      }
    }
    selected.sort((a,b)=>a.rel.localeCompare(b.rel));
    if(selected.length+sqliteFiles.length>L.maxFiles)throw Error('Te veel bestanden voor een back-up');
    for(const f of selected)locks.push(acquire(path.join(dataDir,f.rel)+'.txn',{timeoutMs:5000}));
    const files=[];let total=0;
    const account=(size,name)=>{if(size>L.maxFileBytes)throw Error('Bestand te groot: '+name);total+=size;if(total>L.maxTotalBytes)throw Error('Back-up te groot');};
    for(const f of selected){
      const src=path.join(dataDir,f.rel),st=fs.lstatSync(src);
      if(!st.isFile())throw Error('Geen gewoon bestand: '+f.rel);account(st.size,f.rel);
      const dst=path.join(stage,'data',f.rel);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.copyFileSync(src,dst);
      files.push({path:'data/'+f.rel.split(path.sep).join('/'),sha256:sha(fs.readFileSync(dst))});
    }
    for(const db of sqliteFiles){
      const name=path.basename(db);if(!/^[A-Za-z0-9._-]{1,100}$/.test(name)||fs.lstatSync(db).isSymbolicLink())throw Error('SQLite-bestand niet toegestaan: '+name);
      const dst=path.join(stage,'sqlite',name);fs.mkdirSync(path.dirname(dst),{recursive:true});
      const conn=new DatabaseSync(db);conn.exec('PRAGMA wal_checkpoint(TRUNCATE)');conn.exec(`VACUUM INTO '${dst.replace(/'/g,"''")}'`);conn.close();
      account(fs.statSync(dst).size,name);                                       // SQLite telt mee in dezelfde limieten
      const check=new DatabaseSync(dst);const ok=check.prepare('PRAGMA integrity_check').get().integrity_check==='ok';check.close();
      if(!ok)throw Error('integrity_check mislukt voor '+name);
      files.push({path:'sqlite/'+name,sha256:sha(fs.readFileSync(dst))});
    }
    if(new Set(files.map(f=>f.path)).size!==files.length)throw Error('Dubbele paden in de back-up');
    const manifest={schema:1,createdAt:new Date(clock()).toISOString(),instanceId,coreVersions,files};
    fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(manifest,null,2));
    // Atomische promotie: eerst naar een tijdelijke naam, pas na succes hernoemen.
    const part=target+'.part';
    const tar=target+'.tar.part';
    const packed=spawnSync('tar',['-cf',tar,'-C',stage,'--owner=0','--group=0','--numeric-owner','.']);if(packed.status!==0){fs.rmSync(tar,{force:true});throw Error('tar mislukt');}
    if(recipient){const enc=spawnSync('age',['-r',recipient,'-o',part,tar]);fs.rmSync(tar,{force:true});if(enc.status!==0){fs.rmSync(part,{force:true});throw Error('versleutelen met age mislukt: '+String(enc.stderr||enc.error||'').slice(0,200));}}
    else fs.renameSync(tar,part);
    fs.renameSync(part,target);
    return {target,files:files.length,encrypted:Boolean(recipient)};
  }finally{
    for(const l of locks)l.release();
    if(stage)fs.rmSync(stage,{recursive:true,force:true});
    for(const x of [target+'.part',target+'.tar.part'])fs.rmSync(x,{force:true});
    if(release){try{await release();}catch{}}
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
    if(Number(size)>L.maxFileBytes)throw Error('archief bevat een te groot bestand: '+name);
    total+=Number(size);if(total>L.maxTotalBytes+1048576)throw Error('archief te groot');
  }
  return {entries:lines.length,bytes:total};
}
// Herstellen: eerst een herstelmarkering in een STAGING-map (vóór de extractie), dan decrypt/inspect/extract/verify in die staging, en alleen
// bij een volledig geverifieerd herstel wordt de map atomisch gepromoot naar `into`. Bij elke fout bestaat `into` niet: niets is startbaar.
function verifyBackup({archive,into,identity=null,limits={}}){
  const L={...LIMITS,...limits};
  if(fs.existsSync(into)&&fs.readdirSync(into).length)throw Error('Doelmap is niet leeg: herstel overschrijft nooit bestaande gegevens');
  const parent=path.dirname(into);fs.mkdirSync(parent,{recursive:true});
  const staging=path.join(parent,'.restore-'+crypto.randomBytes(5).toString('hex'));fs.mkdirSync(staging,{mode:0o700});
  const markerPath=path.join(staging,MARKER);
  const writeMarker=(extra)=>fs.writeFileSync(markerPath,JSON.stringify({restoredAt:new Date().toISOString(),verified:false,requires:'bevestiging door de eigenaar; vrijgaven, tokens en fences worden ingetrokken',...extra},null,2),{mode:0o600});
  writeMarker({});                                                         // quarantaine VOOR de extractie
  let tar=archive,temp=null,promoted=false;
  try{
    if(fs.statSync(archive).size>L.maxTotalBytes+4194304)throw Error('archief te groot');
    if(identity){temp=path.join(parent,'.dec-'+crypto.randomBytes(4).toString('hex')+'.tar');const d=spawnSync('age',['-d','-i',identity,'-o',temp,archive]);if(d.status!==0)throw Error('ontsleutelen met age mislukt');if(fs.statSync(temp).size>L.maxTotalBytes+4194304)throw Error('ontsleuteld archief te groot');tar=temp;}
    inspectArchive(tar,L);
    const x=spawnSync('tar',['-xf',tar,'-C',staging,'--no-same-owner','--no-same-permissions','--exclude='+MARKER]);if(x.status!==0)throw Error('uitpakken mislukt');
    const mf=path.join(staging,'manifest.json'),st=fs.lstatSync(mf);if(!st.isFile())throw Error('manifest ontbreekt');
    const manifest=JSON.parse(fs.readFileSync(mf,'utf8'));
    if(manifest.schema!==1)throw Error('Onbekend back-upschema: niet aangeraakt');
    const problems=[];
    if(!Array.isArray(manifest.files)||manifest.files.length>L.maxFiles)throw Error('manifest: onredelijk aantal bestanden');
    const listed=new Set();
    for(const f of manifest.files){
      if(!f||typeof f.path!=='string'||!MANIFEST_PATH.test(f.path)||!/^[0-9a-f]{64}$/.test(f.sha256||'')){problems.push('ongeldig manifestitem');continue;}
      if(listed.has(f.path)){problems.push('dubbel pad in manifest: '+f.path);continue;}
      listed.add(f.path);const p=path.join(staging,f.path);
      const lst=fs.existsSync(p)?fs.lstatSync(p):null;
      if(!lst){problems.push('ontbreekt: '+f.path);continue;}
      if(!lst.isFile()){problems.push('geen gewoon bestand: '+f.path);continue;}
      if(lst.size>L.maxFileBytes){problems.push('te groot: '+f.path);continue;}
      if(sha(fs.readFileSync(p))!==f.sha256)problems.push('hash klopt niet: '+f.path);
      if(f.path.startsWith('sqlite/')){const c=new DatabaseSync(p);if(c.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')problems.push('integriteit: '+f.path);c.close();}
    }
    for(const rel of walk(staging,staging)){const r=rel.split(path.sep).join('/');if(r!=='manifest.json'&&r!==MARKER&&!listed.has(r))problems.push('niet in manifest: '+r);}
    if(problems.length)return {ok:false,problems,manifest,restoredInQuarantine:false,promoted:false};
    writeMarker({verified:true,sourceInstanceId:manifest.instanceId||null,manifestSha256:sha(fs.readFileSync(mf))});
    fs.rmSync(into,{recursive:true,force:true});fs.renameSync(staging,into);promoted=true;     // atomische promotie
    return {ok:true,problems:[],manifest,restoredInQuarantine:true,promoted:true,marker:path.join(into,MARKER)};
  }finally{
    if(temp)fs.rmSync(temp,{force:true});
    if(!promoted)fs.rmSync(staging,{recursive:true,force:true});
  }
}
module.exports={createBackup,verifyBackup,inspectArchive,SECRET_FILE,LIMITS};
