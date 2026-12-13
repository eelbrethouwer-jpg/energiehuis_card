'use strict';
// Shared Agent Core: procesoverstijgende bestandslock. Eén eigenaar tegelijk; verlaten locks worden overgenomen.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

const sleep=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
const held=new Set(); // tokens van dit proces: onderscheidt een eigen lock van een oude met hetzelfde PID
const INCOMPLETE_GRACE_MS=5000,TRANSIENT=new Set(['EPERM','EACCES','EBUSY']);

function inspect(file){
  for(let attempt=1;;attempt++){
    try{
      const text=fs.readFileSync(file,'utf8'),age=Date.now()-fs.statSync(file).mtimeMs;
      const [pidText,token='']=text.trim().split('\n');
      return {pid:Number(pidText),token,age};
    }catch(error){
      if(error.code==='ENOENT')return null;
      // Windows: een bestand dat net wordt verwijderd is even niet leesbaar.
      if(!TRANSIENT.has(error.code))throw error;
      if(attempt>=20)return null;
      sleep(5);
    }
  }
}
function abandoned(owner,staleMs){
  if(!Number.isInteger(owner.pid)||owner.pid<=0)return owner.age>INCOMPLETE_GRACE_MS;
  // Zelfde PID maar niet van ons: overblijfsel van vóór een (container)herstart.
  if(owner.pid===process.pid)return !held.has(owner.token);
  try{process.kill(owner.pid,0);}catch(error){if(error.code==='ESRCH')return true;}
  return staleMs!==null&&owner.age>staleMs;
}
// Het bestand verschijnt in één keer met inhoud; 'wx' is alleen de terugval zonder harde links.
function create(file,content){
  const tmp=`${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmp,content,{mode:0o600});
  try{fs.linkSync(tmp,file);}
  catch(error){
    if(!['EPERM','ENOSYS','ENOTSUP','EOPNOTSUPP','EXDEV'].includes(error.code))throw error;
    fs.writeFileSync(file,content,{flag:'wx',mode:0o600});
  }finally{fs.unlinkSync(tmp);}
}
// Verwijderen van een verlaten lock gebeurt onder een tweede lock, zodat niemand een verse lock wegneemt.
function removeAbandoned(file,staleMs){
  const guard=file+'.takeover';
  try{fs.writeFileSync(guard,String(process.pid),{flag:'wx',mode:0o600});}
  catch(error){
    if(error.code!=='EEXIST'&&!TRANSIENT.has(error.code))throw error;
    try{if(Date.now()-fs.statSync(guard).mtimeMs>INCOMPLETE_GRACE_MS)fs.unlinkSync(guard);}catch{}
    return;
  }
  try{const owner=inspect(file);if(owner&&abandoned(owner,staleMs))fs.unlinkSync(file);}
  catch(error){if(error.code!=='ENOENT'&&!TRANSIENT.has(error.code))throw error;}
  finally{try{fs.unlinkSync(guard);}catch{}}
}
// Geeft {release, owned}. timeoutMs=0: meteen opgeven. staleMs=null: een levende eigenaar wordt nooit verdrongen.
function acquire(file,{timeoutMs=0,staleMs=null}={}){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const token=crypto.randomBytes(12).toString('hex'),deadline=Date.now()+timeoutMs;
  let takeovers=0;
  for(;;){
    try{create(file,`${process.pid}\n${token}\n`);break;}
    catch(error){
      if(error.code!=='EEXIST'&&!TRANSIENT.has(error.code))throw error;
      const owner=inspect(file);
      if(owner&&abandoned(owner,staleMs)&&takeovers++<3){removeAbandoned(file,staleMs);continue;}
      if(Date.now()>=deadline){
        const busy=owner&&Number.isInteger(owner.pid)&&owner.pid>0?`Agent already running (PID ${owner.pid})`:'Agent lock is held';
        throw Object.assign(Error(busy),{code:'ELOCKED'});
      }
      sleep(2+Math.floor(Math.random()*8));
    }
  }
  held.add(token);
  const owned=()=>inspect(file)?.token===token;
  let released=false;
  return {owned,release(){
    if(released)return;released=true;
    try{if(owned())fs.unlinkSync(file);}catch(error){if(error.code!=='ENOENT')throw error;}finally{held.delete(token);}
  }};
}
// Korte, synchrone transactie. `fn` krijgt een controle die vlak vóór het schrijven kan worden aangeroepen.
function withLock(file,fn,{timeoutMs=10000,staleMs=30000}={}){
  const lock=acquire(file,{timeoutMs,staleMs});
  try{return fn(()=>{if(!lock.owned())throw Error('Lock lost before write');});}
  finally{lock.release();}
}
module.exports={acquire,withLock};
