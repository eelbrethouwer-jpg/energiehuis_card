'use strict';
// Consistente back-up (zie docs/platform/BACKUPS.md): SQLite via VACUUM INTO, JSON onder dezelfde bestandslock als de agent,
// manifest met hashes. Versleuteling met het externe gereedschap `age` (geen eigen cryptografie); zonder age weigert de
// back-up tenzij expliciet {unencrypted:true} (alleen voor tests met fictieve gegevens). Geen geheimen in de back-up.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {withLock}=require('../../agent/core/lock.cjs');
const SECRET_FILE=/(^|[\\/])(secrets?|certs?|tokens?)([\\/]|$)|\.(pem|key|p12|pfx)$|runtime-config\.json$/i;
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
function walk(dir,base=dir,out=[]){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p,base,out);else out.push(path.relative(base,p));}return out;}
function createBackup({dataDir,sqliteFiles=[],target,instanceId,coreVersions={},recipient=null,unencrypted=false,clock=()=>Date.now()}){
  if(!recipient&&!unencrypted)throw Error('Versleuteling vereist: geef een age-ontvanger op (of unencrypted voor tests)');
  const stage=fs.mkdtempSync(path.join(path.dirname(target),'.stage-'));
  try{
    const files=[];
    for(const rel of walk(dataDir)){
      if(SECRET_FILE.test(rel)||/\.(tmp|lock)$/i.test(rel))continue;       // nooit geheimen, tijdelijke bestanden of locks
      const src=path.join(dataDir,rel),dst=path.join(stage,'data',rel);fs.mkdirSync(path.dirname(dst),{recursive:true});
      // JSON-geheugen: onder dezelfde bestandslock als de agent, zodat er geen half geschreven bestand in komt.
      const copy=()=>fs.copyFileSync(src,dst);
      /\.json$/i.test(rel)?withLock(src+'.txn',copy):copy();
      files.push({path:'data/'+rel.split(path.sep).join('/'),sha256:sha(fs.readFileSync(dst))});
    }
    for(const db of sqliteFiles){
      const name=path.basename(db),dst=path.join(stage,'sqlite',name);fs.mkdirSync(path.dirname(dst),{recursive:true});
      const conn=new DatabaseSync(db);conn.exec(`VACUUM INTO '${dst.replace(/'/g,"''")}'`);conn.close();
      const check=new DatabaseSync(dst);const ok=check.prepare('PRAGMA integrity_check').get().integrity_check==='ok';check.close();
      if(!ok)throw Error('integrity_check mislukt voor '+name);
      files.push({path:'sqlite/'+name,sha256:sha(fs.readFileSync(dst))});
    }
    const manifest={schema:1,createdAt:new Date(clock()).toISOString(),instanceId,coreVersions,files};
    fs.writeFileSync(path.join(stage,'manifest.json'),JSON.stringify(manifest,null,2));
    const tar=path.join(stage,'..',path.basename(target)+'.tar');
    const packed=spawnSync('tar',['-cf',tar,'-C',stage,'.']);if(packed.status!==0)throw Error('tar mislukt');
    if(recipient){const enc=spawnSync('age',['-r',recipient,'-o',target,tar]);fs.rmSync(tar,{force:true});if(enc.status!==0)throw Error('versleutelen met age mislukt: '+(enc.stderr||enc.error||'')); }
    else fs.renameSync(tar,target);
    return {target,files:files.length,encrypted:Boolean(recipient)};
  }finally{fs.rmSync(stage,{recursive:true,force:true});}
}
// Controle (en uitpakken in een LEGE doelmap): hashes, integriteit, schema. Overschrijft nooit bestaande gegevens.
function verifyBackup({archive,into}){
  if(fs.existsSync(into)&&fs.readdirSync(into).length)throw Error('Doelmap is niet leeg: herstel overschrijft nooit bestaande gegevens');
  fs.mkdirSync(into,{recursive:true});
  const r=spawnSync('tar',['-xf',archive,'-C',into]);if(r.status!==0)throw Error('uitpakken mislukt (versleuteld archief? eerst met age ontsleutelen)');
  const manifest=JSON.parse(fs.readFileSync(path.join(into,'manifest.json'),'utf8'));
  if(manifest.schema!==1)throw Error('Onbekend back-upschema: niet aangeraakt');
  const problems=[];
  for(const f of manifest.files){
    const p=path.join(into,f.path);
    if(!fs.existsSync(p)){problems.push('ontbreekt: '+f.path);continue;}
    if(sha(fs.readFileSync(p))!==f.sha256)problems.push('hash klopt niet: '+f.path);
    if(f.path.startsWith('sqlite/')){const c=new DatabaseSync(p);if(c.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')problems.push('integriteit: '+f.path);c.close();}
  }
  return {ok:problems.length===0,problems,manifest,restoredInQuarantine:true};
}
module.exports={createBackup,verifyBackup,SECRET_FILE};
