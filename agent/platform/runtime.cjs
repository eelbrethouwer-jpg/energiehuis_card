'use strict';
// Eén taakverwerker voor alle agents, op de bestaande gedeelde kern: rechten, opslag, lock en audit.
// Geen netwerk, geen uitvoering van opdrachten en geen planner.
const path=require('node:path');
const {writeJsonAtomic,loadState,map}=require('../core/store.cjs');
const {withLock,acquire}=require('../core/lock.cjs');
const {AuditLog}=require('../core/audit.cjs');
const {ToolRegistry,AGENTS}=require('../core/policy.cjs');
const {validateTask,RESULT_SCHEMA,fingerprint,isObject}=require('./contract.cjs');

// Een agent die geen uitkomst kan geven door ontbrekende gegevens of toestemming gooit Blocked.
class Blocked extends Error{constructor(message){super(message);this.name='Blocked';}}
const MAX_TASKS=200;
class AgentRuntime{
  constructor({dir,agents,clock=()=>Date.now()}){
    this.dir=path.resolve(dir);this.clock=clock;this.file=path.join(this.dir,'platform-state.json');
    this.audit=new AuditLog(path.join(this.dir,'platform-audit.jsonl'),{clock});
    this.agents=new Map();
    for(const a of agents){
      if(!AGENTS[a.id])throw Error('Agent zonder rechtenbeleid: '+a.id);
      if(this.agents.has(a.id))throw Error('Agent dubbel geregistreerd: '+a.id);
      this.agents.set(a.id,a);
    }
  }
  load(){return loadState(this.file,{clock:this.clock,shape:{tasks:map(),memory:map()}}).data;}
  #transaction(fn){
    return withLock(this.file+'.lock',()=>{const data=this.load(),out=fn(data);writeJsonAtomic(this.file,data);return out;});
  }
  // Eén taak per agent tegelijk: anders overschrijft de ene het geheugen van de andere.
  #exclusive(agentId,fn){
    const lock=acquire(path.join(this.dir,`agent-${agentId}.lock`),{timeoutMs:10000});
    try{return fn();}finally{lock.release();}
  }
  // Na een crash is onbekend wat een lopende taak heeft gedaan: nooit vanzelf opnieuw.
  // Taken van een agent die nog bezig is in een ander proces blijven staan.
  recover(){
    const lost=[];
    for(const agentId of this.agents.keys()){
      let lock;try{lock=acquire(path.join(this.dir,`agent-${agentId}.lock`));}catch(e){if(e.code==='ELOCKED')continue;throw e;}
      try{this.#transaction(data=>{
        for(const t of Object.values(data.tasks).filter(t=>t.agent===agentId&&t.status==='running')){
          t.status='interrupted';t.error='Onderbroken; uitkomst onbekend';t.finishedAt=new Date(this.clock()).toISOString();lost.push(t.id);
        }
      });}finally{lock.release();}
    }
    return lost;
  }
  run(task){
    validateTask(task);
    const agent=this.agents.get(task.agent);
    if(!agent)throw Error('Onbekende agent: '+task.agent);
    return this.#exclusive(task.agent,()=>this.#execute(agent,task));
  }
  #execute(agent,task){
    const inputHash=fingerprint(task.input);
    const claim=this.#transaction(data=>{
      const known=data.tasks[task.id];
      if(known){
        if(known.agent!==task.agent||known.inputHash!==inputHash)throw Error('Taak-id bestaat met andere inhoud');
        return {known};
      }
      data.tasks[task.id]={id:task.id,agent:task.agent,requestedBy:task.requestedBy,inputHash,status:'running',startedAt:new Date(this.clock()).toISOString()};
      const ids=Object.keys(data.tasks);
      for(const id of ids.slice(0,Math.max(0,ids.length-MAX_TASKS)))if(data.tasks[id].status!=='running')delete data.tasks[id];
      return {memory:structuredClone(data.memory[task.agent]||{})};
    });
    if(claim.known)return this.#result(claim.known,true);
    const tools=new ToolRegistry({agentId:task.agent,audit:this.audit});
    const memory=claim.memory;
    let status='done',output=null,error=null;
    try{
      output=agent.run(structuredClone(task.input),{memory,tools,now:this.clock()});
      if(!isObject(output))throw Error('Agent gaf geen geldige uitvoer');
    }catch(e){status=e.name==='Blocked'?'blocked':'failed';error=String(e.message).slice(0,200);}
    const record=this.#transaction(data=>{
      const t=data.tasks[task.id];
      Object.assign(t,{status,error,output:status==='done'?output:null,finishedAt:new Date(this.clock()).toISOString()});
      // Geheugen wordt alleen bij een geslaagde taak bewaard.
      if(status==='done')data.memory[task.agent]=memory;
      return t;
    });
    // Alleen verwijzingen in het auditlog, nooit inhoud (privacy).
    this.audit.append({type:'task',agent:task.agent,task:task.id,status,inputHash});
    return this.#result(record,false);
  }
  // Terugkoppeling van de eigenaar: een afgewezen punt komt niet terug.
  feedback(agentId,key,verdict){
    if(!this.agents.has(agentId))throw Error('Onbekende agent: '+agentId);
    if(!['useful','rejected'].includes(verdict))throw Error('Onbekend oordeel');
    this.#exclusive(agentId,()=>this.#transaction(data=>{const m=data.memory[agentId]||={};(m.feedback||={})[String(key).slice(0,120)]=verdict;}));
    this.audit.append({type:'feedback',agent:agentId,verdict});
  }
  status(agentId){
    const tasks=Object.values(this.load().tasks).filter(t=>t.agent===agentId),last=tasks.at(-1)||null;
    const count=s=>tasks.filter(t=>t.status===s).length;
    return {tasks:tasks.length,done:count('done'),blocked:count('blocked'),failed:count('failed'),interrupted:count('interrupted'),
      last:last&&{id:last.id,status:last.status,at:last.finishedAt||last.startedAt,error:last.error||null}};
  }
  #result(t,reused){return {schema:RESULT_SCHEMA,taskId:t.id,agent:t.agent,status:t.status==='running'?'interrupted':t.status,output:t.output??null,error:t.error??null,reused};}
}
module.exports={AgentRuntime,Blocked};
