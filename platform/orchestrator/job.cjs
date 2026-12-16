'use strict';
// Opdrachtformaat (envelope) voor de AI Orchestrator. Volgt het bestaande workerprotocol (docs/platform/WORKERPROTOCOL.md):
// unieke taskId + nonce + expiresAt, exacte commit, opdrachten uit een allowlist, HMAC over alle velden. Geen vrije shell, geen code.
const crypto=require('node:crypto');
// Alleen `readonly-inspect` is uitvoerbaar in de PoC. De overige soorten bestaan als ontwerp en worden door elke worker geweigerd (fail closed).
const KINDS=Object.freeze({
  'readonly-inspect':{executable:true,agents:['readonly-runner'],commands:['git-log','list-files','show-stat','count-files']},
  'implement':{executable:false,agents:['claude-code'],commands:[]},
  'independent-test':{executable:false,agents:['codex'],commands:[]},
  'quality-check':{executable:false,agents:['quality'],commands:[]},
});
const AGENTS=Object.freeze(['readonly-runner','claude-code','codex','quality']);
const FIELDS=['taskId','nonce','issuedAt','expiresAt','kind','agent','repo','commit','command','acceptance','limits','requestedBy','class'];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const isObj=v=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':isObj(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
const mac=(key,env)=>crypto.createHmac('sha256',key).update(canonical(Object.fromEntries(Object.entries(env).filter(([k])=>k!=='sig')))).digest('hex');
function sign(env,key){if(!key||String(key).length<16)throw Error('Ondertekeningssleutel te kort');return {...env,sig:mac(key,env)};}
function verifySig(env,key){
  if(!isObj(env)||typeof env.sig!=='string'||!/^[0-9a-f]{64}$/.test(env.sig))return false;
  const a=Buffer.from(mac(key,env),'hex'),b=Buffer.from(env.sig,'hex');
  return a.length===b.length&&crypto.timingSafeEqual(a,b);
}
// Strikte validatie: onbekende velden, verkeerde types en ongeldige waarden worden geweigerd. Geeft {ok,message}.
function validate(env,{now=Date.now()}={}){
  if(!isObj(env))return {ok:false,message:'geen object'};
  const extra=Object.keys(env).find(k=>k!=='sig'&&!FIELDS.includes(k));
  if(extra)return {ok:false,message:'onbekend veld: '+extra.slice(0,30)};
  if(!UUID.test(env.taskId||''))return {ok:false,message:'ongeldige taskId (uuid v4)'};
  if(!/^[0-9a-f]{32}$/.test(env.nonce||''))return {ok:false,message:'ongeldige nonce'};
  const issued=Date.parse(env.issuedAt),exp=Date.parse(env.expiresAt);
  if(!Number.isFinite(issued)||!Number.isFinite(exp)||exp<=issued||exp-issued>24*3600e3)return {ok:false,message:'ongeldige geldigheid (max 24 uur)'};
  if(exp<=now)return {ok:false,message:'verlopen'};
  if(issued>now+60e3)return {ok:false,message:'uitgegeven in de toekomst'};
  const kind=KINDS[env.kind];
  if(!kind)return {ok:false,message:'onbekende soort'};
  if(!AGENTS.includes(env.agent)||!kind.agents.includes(env.agent))return {ok:false,message:'agent past niet bij de soort'};
  if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}\/[A-Za-z0-9_.-]{1,100}$/.test(env.repo||''))return {ok:false,message:'ongeldige repository'};
  if(!/^[0-9a-f]{40}$/.test(env.commit||''))return {ok:false,message:'alleen een volledige commit-SHA (geen branch of tag)'};
  if(!isObj(env.command)||Object.keys(env.command).join()!=='id'||!/^[a-z][a-z0-9-]{0,30}$/.test(env.command.id||'')||(kind.executable&&!kind.commands.includes(env.command.id)))return {ok:false,message:'opdracht niet in de allowlist'};
  if(!Array.isArray(env.acceptance)||env.acceptance.length<1||env.acceptance.length>10||!env.acceptance.every(a=>typeof a==='string'&&a.length>0&&a.length<=200))return {ok:false,message:'acceptatiecriteria vereist (1–10 regels)'};
  const l=env.limits;
  if(!isObj(l)||Object.keys(l).sort().join()!=='maxOutputKb,timeoutSec'||!Number.isInteger(l.timeoutSec)||l.timeoutSec<1||l.timeoutSec>900||!Number.isInteger(l.maxOutputKb)||l.maxOutputKb<1||l.maxOutputKb>256)return {ok:false,message:'ongeldige limieten'};
  if(typeof env.requestedBy!=='string'||!/^[a-z][a-z0-9_-]{1,30}$/.test(env.requestedBy))return {ok:false,message:'ongeldige aanvrager'};
  if(env.class!=='A')return {ok:false,message:'alleen klasse A (klasse B is nooit uitvoerbaar door een worker)'};
  return {ok:true};
}
function create(spec,key,{now=Date.now(),rand=crypto.randomBytes}={}){
  const b=rand(16);b[6]=(b[6]&0x0f)|0x40;b[8]=(b[8]&0x3f)|0x80;const h=b.toString('hex');
  const env={taskId:`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`,nonce:rand(16).toString('hex'),issuedAt:new Date(now).toISOString(),
    expiresAt:new Date(now+(spec.ttlSec??900)*1000).toISOString(),kind:spec.kind,agent:spec.agent,repo:spec.repo,commit:spec.commit,command:{id:spec.command},acceptance:spec.acceptance,
    limits:{timeoutSec:spec.timeoutSec??60,maxOutputKb:spec.maxOutputKb??64},requestedBy:spec.requestedBy,class:'A'};
  const v=validate(env,{now});if(!v.ok)throw Error('Ongeldige opdracht: '+v.message);
  return sign(env,key);
}
module.exports={KINDS,AGENTS,validate,create,sign,verifySig,canonical};
