'use strict';
// Agentregistratie, resourceplanning en één werkcyclus (claim → start → uitvoeren → rapporteren). Hergebruikt de bestaande
// patronen (workerprotocol, fencing, centrale log); dit is GEEN tweede orchestrator maar de dunne laag die opdrachten aan het platform koppelt.
const {AGENTS,KINDS}=require('./job.cjs');
const NEED_MB={'readonly-runner':64,'claude-code':4096,'codex':2048,'quality':1024};   // Claude Code: officieel ≥ 4 GB RAM; overige waarden zijn schattingen (niet gemeten)
class Registry{
  constructor(){this.agents=new Map();}
  register(a){
    if(!AGENTS.includes(a.id))throw Error('Onbekende agent');
    if(!/^[a-z][a-z0-9_-]{1,31}$/.test(a.account||''))throw Error('Eigen serviceaccount vereist');
    if([...this.agents.values()].some(x=>x.account===a.account&&x.id!==a.id))throw Error('Serviceaccount mag niet gedeeld worden');
    if(a.account==='root')throw Error('root is niet toegestaan');
    this.agents.set(a.id,{id:a.id,account:a.account,maxConcurrent:a.maxConcurrent??1,kinds:Object.entries(KINDS).filter(([,k])=>k.agents.includes(a.id)).map(([n])=>n)});
  }
  get(id){return this.agents.get(id)||null;}
}
// Deterministische resourceplanning: een nieuwe taak start alleen als het vrije geheugen (na reserve) volstaat en de agent zijn limiet niet overschrijdt.
function canStart({agent,freeMb,reserveMb=512,running=[]}){
  const need=NEED_MB[agent.id];
  if(!need)return {ok:false,reason:'onbekende agent'};
  if(running.filter(x=>x===agent.id).length>=agent.maxConcurrent)return {ok:false,reason:'maximaal aantal gelijktijdige taken bereikt'};
  if(freeMb-reserveMb<need)return {ok:false,reason:`te weinig geheugen: ${need} MB nodig, ${Math.max(0,freeMb-reserveMb)} MB vrij`};
  return {ok:true};
}
async function cycle({queue,registry,agentId,workerId,runner,log=()=>{}}){
  const agent=registry.get(agentId);if(!agent)throw Error('Agent niet geregistreerd');
  const claim=queue.claim(workerId,agentId);
  if(!claim)return {idle:true};
  const {envelope,fence}=claim;
  queue.start(envelope.taskId,workerId,fence);
  log('info',`taak ${envelope.taskId} gestart (${envelope.kind})`);
  const hb=setInterval(()=>{try{queue.heartbeat(envelope.taskId,workerId,fence);}catch{}},Math.max(10,Math.floor(queue.leaseMs/3)));
  let result;
  try{result=await runner(envelope);}finally{clearInterval(hb);}
  if(result.status==='completed'){queue.report(envelope.taskId,workerId,fence,result);return {taskId:envelope.taskId,state:'reported',result};}
  queue.fail(envelope.taskId,workerId,fence,result.status+(result.reason?': '+result.reason:''));
  return {taskId:envelope.taskId,state:'failed',result};
}
module.exports={Registry,canStart,cycle,NEED_MB};
