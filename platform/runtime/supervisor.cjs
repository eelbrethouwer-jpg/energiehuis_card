'use strict';
// Runtime-supervisor: start, bewaakt en herstart agents (één proces per agent). Weigert te starten zonder gezaghebbend
// eigenaarschap (fail-closed) en stopt een crashlus. Hergebruikt core/health.cjs voor de gezondheid.
const {fork}=require('node:child_process');
const path=require('node:path');
const {health}=require('../../agent/core/health.cjs');

const STATES=['online','offline','paused','blocked','awaiting_review','awaiting_consent','awaiting_field_validation'];
const LABELS={online:'Online',offline:'Offline',paused:'Gepauzeerd',blocked:'Geblokkeerd',awaiting_review:'Wacht op review',awaiting_consent:'Wacht op toestemming',awaiting_field_validation:'Wacht op praktijkvalidatie'};
// Eén ondubbelzinnige status per agent. Productieagents zonder doorstane gates tonen nooit "Online".
function resolveState({paused,blocked,gates,source,gatesDeclared=false,healthState}){
  if(blocked)return 'blocked';
  if(paused)return 'paused';
  if(source==='live'||gatesDeclared){
    if(gates.review!=='passed')return 'awaiting_review';
    if(gates.consent!=='granted')return 'awaiting_consent';
    if(gates.fieldValidation!=='passed')return 'awaiting_field_validation';
  }
  return ['healthy','degraded'].includes(healthState)?'online':'offline';
}
class Supervisor{
  constructor({ownership,log,root,clock=()=>Date.now(),baseDelayMs=1000,maxCrashes=5,crashWindowMs=300000,staleAfterMs=180000,spawn=fork}){
    Object.assign(this,{ownership,log,root,clock,baseDelayMs,maxCrashes,crashWindowMs,staleAfterMs,spawn});
    this.agents=new Map();
  }
  register(manifest){
    if(this.agents.has(manifest.id))throw Error('Agent al geregistreerd: '+manifest.id);
    this.agents.set(manifest.id,{manifest,child:null,paused:false,blocked:null,crashes:[],heartbeat:null,lastAnalysis:null,status:'stopped',restartTimer:null,identity:null});
  }
  start(id){
    const a=this.agents.get(id);if(!a)throw Error('Onbekende agent');
    if(a.child)return;
    if(a.paused){return;}
    let identity;
    try{identity=this.ownership.acquire(id,'platform');}
    catch(error){a.blocked='eigenaarschap: '+error.message;this.log.write('error',id,'Start geweigerd (fail-closed): '+error.message);return;}
    a.blocked=null;a.identity=identity;
    const child=this.spawn(path.resolve(this.root,a.manifest.entry),[],{env:{PATH:process.env.PATH,AGENT_ID:id,AGENT_EPOCH:String(identity.epoch),AGENT_FENCE:identity.fence,AGENT_SOURCE:a.manifest.source},stdio:['ignore','ignore','ignore','ipc']});
    a.child=child;a.status='starting';
    child.on('message',m=>{
      if(m&&m.type==='heartbeat'){a.heartbeat=this.clock();a.status='active';if(m.lastAnalysis)a.lastAnalysis=m.lastAnalysis;}
      if(m&&m.type==='fenced-check'){try{this.ownership.verify(id,m.epoch,m.fence);child.send({type:'fenced-ok'});}catch(e){child.send({type:'fenced-rejected',reason:e.message});}}
    });
    child.on('exit',(code,signal)=>{
      a.child=null;a.status='stopped';const now=this.clock();
      this.log.write(code===0&&!signal?'info':'warn',id,`Proces gestopt (code ${code}, signaal ${signal})`);
      if(a.paused||a.stopRequested){a.stopRequested=false;return;}
      a.crashes=a.crashes.filter(t=>now-t<this.crashWindowMs);a.crashes.push(now);
      if(a.crashes.length>this.maxCrashes){a.blocked='crashlus: '+a.crashes.length+' herstarts binnen '+Math.round(this.crashWindowMs/60000)+' min; handmatig hervatten';this.log.write('error',id,a.blocked);return;}
      const delay=this.baseDelayMs*2**Math.min(a.crashes.length-1,5);
      a.restartTimer=setTimeout(()=>{a.restartTimer=null;this.start(id);},delay);a.restartTimer.unref?.();
    });
  }
  stop(id){const a=this.agents.get(id);if(!a)return;a.stopRequested=true;clearTimeout(a.restartTimer);a.restartTimer=null;if(a.child)a.child.kill('SIGTERM');}
  pause(id){const a=this.agents.get(id);a.paused=true;this.stop(id);this.log.write('info',id,'Gepauzeerd');}
  resume(id){const a=this.agents.get(id);a.paused=false;a.crashes=[];a.blocked=null;this.start(id);this.log.write('info',id,'Hervat');}
  stopAll(){const waits=[];for(const [id,a] of this.agents){const c=a.child;this.stop(id);if(c)waits.push(new Promise(r=>c.once('exit',r)));}return Promise.all(waits);}
  status(id,now=this.clock()){
    const a=this.agents.get(id),own=this.ownership.get(id);
    const beat=a.heartbeat?new Date(a.heartbeat).toISOString():null;
    const h=health({status:a.status==='active'?'active':a.status,heartbeat:beat,lastAnalysis:a.lastAnalysis,consecutiveFailures:a.crashes.length},{now,staleAfterMs:this.staleAfterMs});
    const blocked=a.blocked||(this.ownership.quarantined?'platform in quarantaine':null);
    const state=resolveState({paused:a.paused,blocked,gates:a.manifest.gates,source:a.manifest.source,gatesDeclared:a.manifest.gatesDeclared,healthState:h.state});
    return {agentId:id,name:a.manifest.name,version:a.manifest.version,coreVersion:a.manifest.coreVersion,level:a.manifest.level,source:a.manifest.source,state,stateLabel:LABELS[state],blockedReason:blocked,
      health:h,schedule:{intervalSec:a.manifest.schedule.intervalSec},lastAnalysis:a.lastAnalysis,gates:a.manifest.gates,owner:own?{owner:own.owner,epoch:own.epoch,state:own.state}:null,
      permissions:a.manifest.effects.map(e=>({effect:e,allowed:true})),missing:[],advice:[]};
  }
  list(){return [...this.agents.keys()].map(id=>this.status(id));}
}
module.exports={Supervisor,resolveState,STATES,LABELS};
