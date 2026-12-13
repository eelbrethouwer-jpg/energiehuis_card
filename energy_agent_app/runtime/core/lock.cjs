'use strict';
// Shared Agent Core: procesoverstijgende bestandslock. Eén eigenaar tegelijk. Een levende eigenaar wordt nooit
// verdrongen, hoe oud de lock ook lijkt; alleen een aantoonbaar beëindigde eigenaar wordt opgevolgd.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');

const sleep=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
const held=new Set(); // tokens van dit proces: onderscheidt een eigen lock van een oude met hetzelfde PID
const INCOMPLETE_GRACE_MS=5000,TRANSIENT=new Set(['EPERM','EACCES','EBUSY']);
// Jonge locks worden niet nagetrokken; dat scheelt een dure navraag bij gewone drukte.
const PROBE_AFTER_MS=1000,CLOCK_SLACK_MS=5000;

function inspect(file){
  for(let attempt=1;;attempt++){
    try{
      const text=fs.readFileSync(file,'utf8'),written=fs.statSync(file).mtimeMs;
      const [pidText,token='',identity='',stamp='']=text.split('\n');
      // Het door de eigenaar vastgelegde schrijftijdstip gaat voor de bestandstijd.
      return {pid:Number(pidText),token,identity,written:Number(stamp)||written,age:Date.now()-written};
    }catch(error){
      if(error.code==='ENOENT')return null;
      // Windows: een bestand dat net wordt verwijderd is even niet leesbaar.
      if(!TRANSIENT.has(error.code))throw error;
      if(attempt>=20)return null;
      sleep(5);
    }
  }
}
// Linux: opstart-id plus starttick is een exacte procesidentiteit, ongevoelig voor klokcorrecties.
function linuxIdentity(pid){
  try{
    const stat=fs.readFileSync(`/proc/${pid}/stat`,'utf8');
    const ticks=stat.slice(stat.lastIndexOf(')')+2).split(' ')[19];
    return `linux:${fs.readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim()}:${ticks}`;
  }catch{return '';}
}
// Elders: het starttijdstip volgens het besturingssysteem. Niet te bepalen = null.
function startedAt(pid){
  try{
    const [command,args]=process.platform==='win32'
      ?['powershell.exe',['-NoProfile','-NonInteractive','-Command',`(Get-Process -Id ${pid}).StartTime.ToUniversalTime().ToString('o')`]]
      :['ps',['-o','lstart=','-p',String(pid)]];
    const at=Date.parse(execFileSync(command,args,{encoding:'utf8',timeout:10000,windowsHide:true,stdio:['ignore','pipe','ignore']}).trim());
    return Number.isFinite(at)?at:null;
  }catch{return null;}
}
// Hoort het levende proces met dit PID aantoonbaar niet bij de lock (hergebruikt nummer)?
function reused(owner){
  if(owner.identity.startsWith('linux:')){const now=linuxIdentity(owner.pid);return Boolean(now)&&now!==owner.identity;}
  const started=startedAt(owner.pid);
  // Een proces dat pas na het schrijven van de lock startte, kan haar niet hebben geschreven.
  return started!==null&&started>owner.written+CLOCK_SLACK_MS;
}
function abandoned(owner,checked){
  if(!Number.isInteger(owner.pid)||owner.pid<=0)return owner.age>INCOMPLETE_GRACE_MS;
  // Zelfde PID maar niet van ons: overblijfsel van vóór een (container)herstart.
  if(owner.pid===process.pid)return !held.has(owner.token);
  try{process.kill(owner.pid,0);}catch(error){if(error.code==='ESRCH')return true;}
  // Niet te bepalen geldt als levend: wachtenden stoppen dan gecontroleerd met ELOCKED.
  if(owner.age<=PROBE_AFTER_MS)return false;
  if(!checked.has(owner.token))checked.set(owner.token,reused(owner));
  return checked.get(owner.token);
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
// Verwijderen van een verlaten lock gebeurt onder een wachter die bij precies die lock hoort. Een wachter van een
// levend proces wordt nooit weggehaald; na een crash volgt een wachter met een hoger nummer.
function removeAbandoned(file,target,checked){
  const prefix=`${file}.takeover.${target.token||Math.trunc(target.written)}.`;
  for(let n=0;n<10;n++){
    const guard=prefix+n;
    try{create(guard,`${process.pid}\n`);}
    catch(error){
      if(TRANSIENT.has(error.code))return;
      if(error.code!=='EEXIST')throw error;
      const owner=inspect(guard);
      if(!owner)return;
      try{process.kill(owner.pid,0);return;}catch(dead){if(dead.code!=='ESRCH')return;}
      continue;
    }
    try{
      const owner=inspect(file);
      if(owner&&owner.token===target.token&&abandoned(owner,checked))fs.unlinkSync(file);
    }catch(error){if(error.code!=='ENOENT'&&!TRANSIENT.has(error.code))throw error;}
    finally{for(let i=n;i>=0;i--){try{fs.unlinkSync(prefix+i);}catch{}}}
    return;
  }
}
let identity=null;
// Geeft {release, owned}. timeoutMs=0: meteen opgeven.
function acquire(file,{timeoutMs=0}={}){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const token=crypto.randomBytes(12).toString('hex'),deadline=Date.now()+timeoutMs,checked=new Map();
  identity??=process.platform==='linux'?linuxIdentity(process.pid):'';
  let takeovers=0;
  for(;;){
    try{create(file,`${process.pid}\n${token}\n${identity}\n${Date.now()}\n`);break;}
    catch(error){
      if(error.code!=='EEXIST'&&!TRANSIENT.has(error.code))throw error;
      const owner=inspect(file);
      if(owner&&takeovers<3&&abandoned(owner,checked)){takeovers++;removeAbandoned(file,owner,checked);continue;}
      if(Date.now()>=deadline){
        const busy=owner&&Number.isInteger(owner.pid)&&owner.pid>0?`Agent already running (PID ${owner.pid}, lock ${file})`:`Agent lock is held (${file})`;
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
function withLock(file,fn,{timeoutMs=10000}={}){
  const lock=acquire(file,{timeoutMs});
  try{return fn(()=>{if(!lock.owned())throw Error('Lock lost before write');});}
  finally{lock.release();}
}
module.exports={acquire,withLock};
