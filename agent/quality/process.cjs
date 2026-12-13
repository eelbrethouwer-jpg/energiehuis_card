'use strict';
// Een commando starten zonder shell, met geschoonde omgeving, tijdslimiet en beperkte uitvoer.
// Dit is geen sandbox: de code draait met de rechten van de gebruiker. Draai alleen vertrouwde repositories.
const fs=require('node:fs');
const path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');

// Alleen wat nodig is om programma's te vinden. Geen tokens, sleutels of profielmappen van de gebruiker.
const PASS_THROUGH=['PATH','Path','PATHEXT','SystemRoot','windir','ComSpec','SystemDrive','ProgramFiles','ProgramFiles(x86)','ProgramW6432','ProgramData','LANG','LC_ALL'];
function cleanEnv(home,extra={},source=process.env){
  const env={};
  for(const key of PASS_THROUGH)if(source[key]!==undefined)env[key]=source[key];
  const temp=path.join(home,'tmp'),local=path.join(home,'appdata');
  fs.mkdirSync(temp,{recursive:true});fs.mkdirSync(local,{recursive:true});
  Object.assign(env,{HOME:home,USERPROFILE:home,APPDATA:local,LOCALAPPDATA:local,TEMP:temp,TMP:temp,TMPDIR:temp,CI:'1',GIT_TERMINAL_PROMPT:'0',GCM_INTERACTIVE:'never'});
  return Object.assign(env,extra);
}
// Aanvullend vangnet; de eigenlijke bescherming is dat productiegeheimen niet in de testomgeving komen.
// Willekeurige persoonsgegevens worden hiermee niet gegarandeerd herkend.
const SECRETS=[/gh[pousr]_[A-Za-z0-9]{16,}/g,/github_pat_[A-Za-z0-9_]{20,}/g,/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,/\bAKIA[0-9A-Z]{16}\b/g,/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/g,/(\/\/)[^/\s:@]+:[^/\s@]+@/g,
  /((?:token|secret|password|passwd|api[_-]?key)["']?\s*[=:]\s*["']?)(?!\[verwijderd\])[^\s"',;}]{6,}/gi];
const SECRET_NAME=/TOKEN|SECRET|PASSWORD|PASSWD|KEY|CREDENTIAL/i;
// ANSI/OSC-reeksen en overige besturingstekens (behalve tab en regeleinde).
const CONTROL=/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b\[[0-?]*[ -\/]*[@-~]|\u001b.|[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
const knownSecrets=(source=process.env)=>Object.entries(source).filter(([k,v])=>SECRET_NAME.test(k)&&typeof v==='string'&&v.length>=6).map(([,v])=>v);
function redact(text,known=knownSecrets()){
  let out=String(text).replace(CONTROL,'');
  // Geheimen die dit proces zelf kent, ongeacht hun vorm.
  for(const value of known)out=out.split(value).join('[verwijderd]');
  return SECRETS.reduce((t,re)=>t.replace(re,(m,prefix)=>(typeof prefix==='string'?prefix:'')+'[verwijderd]'),out);
}
function killTree(child){
  if(process.platform==='win32')spawnSync('taskkill',['/pid',String(child.pid),'/t','/f'],{stdio:'ignore'});
  else{try{process.kill(-child.pid,'SIGKILL');}catch{child.kill('SIGKILL');}}
}
function run(argv,{cwd,env,timeoutMs,maxOutput=200000,stdinFile=null,clock=()=>Date.now()}){
  return new Promise(resolve=>{
    const started=clock();let output='',timedOut=false,done=false,child;
    const finish=(code,error=null)=>{if(done)return;done=true;clearTimeout(timer);
      // Eerst opschonen, dan afkappen: een half geheim aan de rand blijft anders staan.
      resolve({code,error,timedOut,ms:clock()-started,output:redact(output).slice(-maxOutput)});};
    let timer;
    try{child=spawn(argv[0]==='node'?process.execPath:argv[0],argv.slice(1),{cwd,env,shell:false,windowsHide:true,detached:process.platform!=='win32',stdio:[stdinFile?'pipe':'ignore','pipe','pipe']});}
    catch(error){return resolve({code:null,error:error.code||error.message,timedOut:false,ms:0,output:''});}
    if(stdinFile){child.stdin.on('error',()=>{});fs.createReadStream(stdinFile).on('error',()=>child.stdin.end()).pipe(child.stdin);}
    // Ruimer bewaren dan nodig en op een regelgrens afkappen.
    const collect=chunk=>{output+=chunk;if(output.length>maxOutput*3){const cut=output.slice(-maxOutput*2),line=cut.indexOf('\n');output=line<0?cut:cut.slice(line+1);}};
    child.stdout.setEncoding('utf8').on('data',collect);child.stderr.setEncoding('utf8').on('data',collect);
    timer=setTimeout(()=>{timedOut=true;killTree(child);setTimeout(()=>{child.stdout.destroy();child.stderr.destroy();finish(null);},5000).unref();},timeoutMs);
    child.on('error',error=>finish(null,error.code||error.message));
    // Achtergebleven kindprocessen in dezelfde groep worden niet meegenomen naar de volgende stap.
    if(process.platform!=='win32')child.on('exit',()=>{try{process.kill(-child.pid,'SIGKILL');}catch{}});
    child.on('close',code=>finish(code));
  });
}
module.exports={run,cleanEnv,redact};
