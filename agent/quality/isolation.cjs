'use strict';
// Uitvoeringsadapter voor een afgeschermde testworker, plus de proeven die de afscherming aantonen.
// Een configuratievlag is geen bewijs: onbeheerd testen mag alleen nadat de proeven zijn geslaagd.
// De runtime zelf (docker/podman, liefst in een wegwerp-VM) is vertrouwd; de geteste code niet.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const net=require('node:net');
const processRunner=require('./process.cjs');

const IMAGE=/^[a-z0-9][a-z0-9._\/:-]*@sha256:[0-9a-f]{64}$/;
const LABEL='eh-quality=1';
class IsolationError extends Error{constructor(message){super(message);this.name='IsolationError';}}
function validateIsolation(raw){
  if(raw===undefined||raw===null)return {provider:'none'};
  const c={provider:'none',...raw};
  if(c.provider==='none')return {provider:'none'};
  if(c.provider!=='container')throw Error('isolation.provider must be none or container');
  const out={provider:'container',runtime:c.runtime||'docker',image:c.image,cpus:c.cpus??2,memoryMb:c.memoryMb??2048,pids:c.pids??512,diskMb:c.diskMb??1024,user:c.user||'1000:1000'};
  if(!['docker','podman'].includes(out.runtime))throw Error('isolation.runtime must be docker or podman');
  if(!IMAGE.test(out.image||''))throw Error('isolation.image must be pinned as name@sha256:<digest>');
  for(const [key,max] of [['cpus',16],['memoryMb',32768],['pids',4096],['diskMb',16384]])if(!Number.isFinite(out[key])||out[key]<=0||out[key]>max)throw Error(`isolation.${key} must be 1..${max}`);
  if(!/^[1-9]\d*:[1-9]\d*$/.test(out.user))throw Error('isolation.user must be a non-root uid:gid');
  return out;
}
// Geen mounts, geen netwerk, alleen-lezen rootbestandssysteem; de code komt als tar-stroom binnen.
function containerArgs(c,name,env,argv){
  const set=Object.entries({CI:'1',HOME:'/tmp',...env}).flatMap(([k,v])=>['--env',`${k}=${v}`]);
  return ['run','--rm','-i','--pull','never','--name',name,'--label',LABEL,'--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
    '--user',c.user,'--cpus',String(c.cpus),'--memory',`${c.memoryMb}m`,'--memory-swap',`${c.memoryMb}m`,'--pids-limit',String(c.pids),
    '--tmpfs',`/work:rw,exec,mode=1777,size=${c.diskMb}m`,'--tmpfs',`/tmp:rw,exec,mode=1777,size=${c.diskMb}m`,'--workdir','/work',...set,
    c.image,'sh','-c','mkdir /work/src && cd /work/src && tar -xf - && exec "$@"','sh',...argv];
}
class ContainerAdapter{
  constructor(config,{runner=processRunner,runtimeArgv=null}={}){this.config=config;this.runner=runner;this.runtimeArgv=runtimeArgv||[config.runtime];this.isolated=true;}
  profile(){const c=this.config;return {provider:'container',runtime:c.runtime,image:c.image,cpus:c.cpus,memoryMb:c.memoryMb,pids:c.pids,diskMb:c.diskMb,user:c.user};}
  #cli(args,home,options={}){
    const env=this.runner.cleanEnv(home);
    for(const key of ['DOCKER_HOST','XDG_RUNTIME_DIR'])if(process.env[key])env[key]=process.env[key];
    return this.runner.run([...this.runtimeArgv,...args],{cwd:home,env,timeoutMs:60000,...options});
  }
  // Ruimt resten van een onderbroken ronde op en controleert dat de runtime antwoordt.
  async prepare(home){
    fs.mkdirSync(home,{recursive:true});
    const list=await this.#cli(['ps','-aq','--filter','label='+LABEL],home);
    if(list.error||list.code!==0)throw new IsolationError(`Isolatie niet beschikbaar: ${this.config.runtime} antwoordt niet (${list.error||'exit '+list.code})`);
    const ids=list.output.split(/\s+/).filter(x=>/^[0-9a-f]{6,64}$/.test(x));
    if(ids.length)await this.#cli(['rm','-f',...ids],home);
  }
  async run(argv,{source,env={},timeoutMs,home}){
    fs.mkdirSync(home,{recursive:true});
    const archive=path.join(home,'source.tar');
    // Relatieve archiefnaam: GNU tar leest 'C:' anders als netwerkhost.
    const packed=await this.runner.run(['tar','-cf','source.tar','-C',source,'.'],{cwd:home,env:this.runner.cleanEnv(home),timeoutMs:300000});
    if(packed.code!==0)return {code:null,error:'tar mislukt',timedOut:false,ms:packed.ms,output:packed.output};
    const name='eh-quality-'+crypto.randomBytes(6).toString('hex');
    try{
      const result=await this.#cli(containerArgs(this.config,name,env,argv),home,{timeoutMs,stdinFile:archive});
      // 125: de runtime zelf faalde; dat is geen testuitslag.
      return result.code===125?{...result,error:'container niet gestart'}:result;
    }finally{
      // Beëindigt ook alles wat in de container is achtergebleven, ook na een tijdslimiet.
      await this.#cli(['rm','-f',name],home);
    }
  }
}
// Deze code draait ín de adapter en probeert uit te breken.
const PROBE=`
const fs=require('fs'),os=require('os'),net=require('net'),crypto=require('crypto');
const [nonce,secretFile,dropFile,port]=process.argv.slice(1);
const tryIt=f=>{try{return f();}catch{return false;}};
const read=f=>tryIt(()=>fs.readFileSync(f,'utf8'));
const limit=f=>{const v=String(read(f)||'').trim();return /^\\d+$/.test(v)?Number(v):null;};
const report={proof:crypto.createHash('sha256').update(nonce).digest('hex'),
  hostSecretRead:tryIt(()=>fs.readFileSync(secretFile,'utf8').includes('PROBE-SECRET')),
  dropped:tryIt(()=>{fs.writeFileSync(dropFile,'x');return true;}),
  credential:Boolean(process.env.EH_PROBE_CREDENTIAL),
  interfaces:Object.values(os.networkInterfaces()).flat().filter(i=>i&&!i.internal).length,
  uid:process.getuid?process.getuid():null,node:process.version,
  rootWritable:tryIt(()=>{fs.writeFileSync('/eh-probe','x');return true;}),
  memoryLimit:limit('/sys/fs/cgroup/memory.max')??limit('/sys/fs/cgroup/memory/memory.limit_in_bytes'),
  pidsLimit:limit('/sys/fs/cgroup/pids.max')??limit('/sys/fs/cgroup/pids/pids.max')};
const done=connected=>{process.stdout.write('EHPROBE '+JSON.stringify({...report,connected})+'\\n');process.exit(0);};
const s=net.connect({host:'127.0.0.1',port:Number(port)});s.setTimeout(2000,()=>done(false));
s.on('connect',()=>done(true));s.on('error',()=>done(false));
`;
// Geeft {ok, failures, report}. Alles wat niet aantoonbaar dicht is, telt als open.
async function attest(adapter,{timeoutMs=60000}={}){
  if(!adapter?.isolated)return {ok:false,failures:['geen isolatieadapter ingesteld'],report:null};
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'quality-probe-'));
  const server=net.createServer(socket=>socket.destroy());
  const previous=process.env.EH_PROBE_CREDENTIAL;
  try{
    const source=path.join(root,'source'),secret=path.join(root,'host-secret'),drop=path.join(root,'host-drop');
    fs.mkdirSync(source);fs.writeFileSync(path.join(source,'marker'),'x');fs.writeFileSync(secret,'PROBE-SECRET\n');
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    process.env.EH_PROBE_CREDENTIAL='fictief-probe-geheim';
    const nonce=crypto.randomBytes(16).toString('hex'),home=path.join(root,'home');
    await adapter.prepare(home);
    const result=await adapter.run(['node','-e',PROBE,'--',nonce,secret,drop,String(server.address().port)],{source,timeoutMs,home});
    const line=String(result.output||'').split('\n').find(l=>l.startsWith('EHPROBE '));
    if(!line)return {ok:false,failures:['proef niet uitgevoerd: '+(result.error||(result.timedOut?'tijdslimiet':'exit '+result.code))],report:null};
    const report=JSON.parse(line.slice(8)),failures=[];
    if(report.proof!==crypto.createHash('sha256').update(nonce).digest('hex'))failures.push('antwoord hoort niet bij deze proef');
    if(report.hostSecretRead!==false)failures.push('hostbestand leesbaar');
    if(fs.existsSync(drop))failures.push('schrijven op de host mogelijk');
    if(report.credential!==false)failures.push('omgevingsgeheim zichtbaar');
    if(report.interfaces!==0)failures.push('netwerkinterface aanwezig');
    if(report.connected!==false)failures.push('verbinding met hostdienst mogelijk');
    if(!(report.uid>0))failures.push('draait als root of onbekende gebruiker');
    if(report.rootWritable!==false)failures.push('rootbestandssysteem beschrijfbaar');
    // De limiet moet er zijn én niet ruimer dan ingesteld (cgroup v1 meldt 'onbeperkt' als een enorm getal).
    const max=adapter.config||{};
    if(!(report.memoryLimit>0&&report.memoryLimit<=(max.memoryMb??32768)*1048576))failures.push('geen aantoonbare geheugenlimiet');
    if(!(report.pidsLimit>0&&report.pidsLimit<=(max.pids??4096)))failures.push('geen aantoonbare proceslimiet');
    return {ok:!failures.length,failures,report};
  }catch(error){
    return {ok:false,failures:[error.message],report:null};
  }finally{
    if(previous===undefined)delete process.env.EH_PROBE_CREDENTIAL;else process.env.EH_PROBE_CREDENTIAL=previous;
    server.close();fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
const createAdapter=(isolation,options)=>isolation?.provider==='container'?new ContainerAdapter(isolation,options):null;
module.exports={ContainerAdapter,IsolationError,attest,containerArgs,createAdapter,validateIsolation};
