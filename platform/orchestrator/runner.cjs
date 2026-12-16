'use strict';
// Worker-kant van de PoC: voert UITSLUITEND alleen-lezen git-opdrachten uit op een exacte commit. Geen shell, geen checkout, geen netwerk,
// geen AI-aanroep, minimale omgeving. De worker vertrouwt de envelope niet blindelings: eigen allowlist, eigen padcontrole.
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {redact}=require('../../agent/quality/process.cjs');
const {validate,verifySig,KINDS}=require('./job.cjs');
// Eigen kopie van de allowlist (niet uit de envelope of de geïnspecteerde repository).
const ARGV=Object.freeze({
  'git-log':c=>['log','-n','20','--no-color','--date=short','--format=%H %ad %s',c],
  'list-files':c=>['ls-tree','-r','--name-only',c],
  'show-stat':c=>['show','--stat','--no-color','--format=%H %s',c],
  'count-files':c=>['ls-tree','-r','--name-only',c],
});
function repoDir(repos,workRoot,repo){
  const dir=repos[repo];if(!dir)throw Error('Repository niet in de lokale registratie');
  const real=fs.realpathSync(dir),root=fs.realpathSync(workRoot);
  if(real!==root&&!real.startsWith(root+path.sep))throw Error('Repository ligt buiten de werkmap');
  return real;
}
function git(dir,args,{timeoutMs,maxBytes}){
  return new Promise(resolve=>{
    const home=fs.mkdtempSync(path.join(os.tmpdir(),'orc-'));
    const env={PATH:process.env.PATH||'/usr/bin:/bin',HOME:home,LANG:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_TERMINAL_PROMPT:'0',GIT_OPTIONAL_LOCKS:'0'};
    const child=spawn('git',['--no-pager','-C',dir,'-c','core.fsmonitor=false','-c','core.hooksPath=/dev/null',...args],{shell:false,env,stdio:['ignore','pipe','pipe']});
    let out='',truncated=false,timedOut=false;
    const kill=setTimeout(()=>{timedOut=true;child.kill('SIGKILL');},timeoutMs);
    const take=b=>{const t=b.toString('utf8'),room=maxBytes-out.length;if(room<=0){truncated=true;return;}if(t.length>room)truncated=true;out+=t.slice(0,room);};
    child.stdout.on('data',take);child.stderr.on('data',take);
    child.on('error',e=>{clearTimeout(kill);fs.rmSync(home,{recursive:true,force:true});resolve({code:-1,out:String(e.message),truncated,timedOut});});
    child.on('close',code=>{clearTimeout(kill);fs.rmSync(home,{recursive:true,force:true});resolve({code,out,truncated,timedOut});});
  });
}
async function runReadonly(envelope,{key,repos,workRoot,workerId,now=Date.now()}){
  // Elke worker controleert zelf: handtekening, geldigheid, soort, allowlist en uitvoerbaarheid.
  if(!verifySig(envelope,key))return {status:'rejected',reason:'ongeldige handtekening'};
  const v=validate(envelope,{now});if(!v.ok)return {status:'rejected',reason:v.message};
  if(!KINDS[envelope.kind]?.executable||!ARGV[envelope.command.id])return {status:'rejected',reason:'soort of opdracht niet uitvoerbaar op deze worker'};
  const started=Date.now();
  try{
    const dir=repoDir(repos,workRoot,envelope.repo);
    const lim={timeoutMs:envelope.limits.timeoutSec*1000,maxBytes:envelope.limits.maxOutputKb*1024};
    const exists=await git(dir,['cat-file','-e',envelope.commit+'^{commit}'],lim);
    if(exists.code!==0)return {status:'error',reason:'commit niet gevonden in de lokale kopie',workerId};
    const r=await git(dir,ARGV[envelope.command.id](envelope.commit),lim);
    let output=r.out;
    if(envelope.command.id==='count-files')output=String(r.out.split('\n').filter(Boolean).length)+' bestanden';
    return {status:r.timedOut?'timeout':r.code===0?'completed':'error',exitCode:r.code,commit:envelope.commit,commandId:envelope.command.id,truncated:r.truncated,
      outputTail:redact(output).slice(-envelope.limits.maxOutputKb*1024),durationMs:Date.now()-started,workerId};
  }catch(e){return {status:'error',reason:redact(String(e.message)).slice(0,200),workerId};}
}
module.exports={runReadonly,ARGV};
