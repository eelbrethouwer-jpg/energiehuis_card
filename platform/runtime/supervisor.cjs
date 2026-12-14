'use strict';
// Runtime-supervisor: start, bewaakt en herstart agents (één proces per agent). Weigert te starten zonder gezaghebbend
// eigenaarschap (fail-closed) en stopt een crashlus. Hergebruikt core/health.cjs voor de gezondheid.
const {fork}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
const crypto=require('node:crypto');
const {health}=require('../../agent/core/health.cjs');

const STATES=['online','offline','paused','blocked','awaiting_review','awaiting_consent','awaiting_field_validation'];
const LABELS={online:'Online',offline:'Offline',paused:'Gepauzeerd',blocked:'Geblokkeerd',awaiting_review:'Wacht op review',awaiting_consent:'Wacht op toestemming',awaiting_field_validation:'Wacht op praktijkvalidatie'};
// Eén ondubbelzinnige status per agent. Productieagents zonder doorstane gates tonen nooit "Online".
function resolveState({paused,blocked,gates,gatesRequired,healthState}){
  if(blocked)return 'blocked';
  if(paused)return 'paused';
  if(gatesRequired){
    if(gates.review!=='passed')return 'awaiting_review';
    if(gates.consent!=='granted')return 'awaiting_consent';
    if(gates.fieldValidation!=='passed')return 'awaiting_field_validation';
  }
  return ['healthy','degraded'].includes(healthState)?'online':'offline';
}
class Supervisor{
  constructor({ownership,gates,log,root,allowFixtures=false,allowLive=false,gateCheckMs=2000,clock=()=>Date.now(),baseDelayMs=1000,maxCrashes=5,crashWindowMs=300000,staleAfterMs=180000,spawn=fork}){
    Object.assign(this,{ownership,gates,log,root,allowFixtures,allowLive,gateCheckMs,clock,baseDelayMs,maxCrashes,crashWindowMs,staleAfterMs,spawn});
    this.agents=new Map();this.lastTouch=0;
  }
  // Vrijgave is commitgebonden en komt uit de vertrouwde GateStore, nooit uit het manifest of de agent.
  gatesRequired(a){return a.manifest.source==='live'||Boolean(this.gates&&this.gates.has(a.manifest.id));}
  // De sha256 van het bestand dat daadwerkelijk wordt geladen: de vrijgave is aan dit artifact gebonden, niet aan een declaratie.
  artifactOf(a){try{return crypto.createHash('sha256').update(fs.readFileSync(path.resolve(this.root,a.manifest.entry))).digest('hex');}catch{return null;}}
  gateStatus(a,artifact=a.loadedArtifact??this.artifactOf(a)){return this.gates?this.gates.status(a.manifest.id,a.manifest.commit,artifact):{review:'pending',consent:'pending',fieldValidation:'pending'};}
  gateOk(a,artifact){
    if(a.manifest.source==='fixture'&&!this.allowFixtures)return 'fixture-agents zijn hier niet toegestaan';
    // Dit is een fixture-only release candidate: echte (live) agents starten pas als de eigenaar dit expliciet inschakelt én er een externe getuige is.
    if(a.manifest.source==='live'){if(!this.allowLive)return 'live-agents zijn in deze release candidate niet toegestaan (fixture-only)';if(!this.ownership.hasWitness)return 'live-agents vereisen een externe getuige voor het eigenaarschap';}
    if(!this.gatesRequired(a))return null;
    if(!artifact)return 'artifact is niet te lezen';
    return this.gates&&this.gates.allPassed(a.manifest.id,a.manifest.commit,artifact)?null:'vrijgave (review/toestemming/praktijkvalidatie) voor deze commit en dit artifact ontbreekt of is ingetrokken';
  }
  // Tijdens uitvoering afdwingen: ingetrokken vrijgave, quarantaine of verloren getuige stoppen het proces direct.
  enforce(){
    try{this.ownership.check();}catch{}
    for(const [id,a] of this.agents){
      if(!a.child)continue;
      let why=null;
      if(this.ownership.quarantined)why='platform in quarantaine ('+this.ownership.reasons.join(', ')+')';
      else{const r=this.gateOk(a,a.loadedArtifact);if(r)why=r;}
      if(why){a.blocked=(this.ownership.quarantined?'quarantaine: ':'vrijgave ingetrokken: ')+why;this.log.write('error',id,'Proces gestopt door afdwinging: '+why);this.stop(id);}
    }
  }
  // Voor schrijfacties van agents (API): zelfde controles als bij het starten, vlak vóór de write.
  authorizeWrite(id,epoch,fence){
    const a=this.agents.get(id);
    if(!a||!a.child)throw Object.assign(new Error('agent draait niet'),{status:409});
    this.ownership.verify(id,epoch,fence);
    const why=this.gateOk(a,a.loadedArtifact);if(why)throw Object.assign(new Error(why),{status:409});
    return true;
  }
  register(manifest){
    if(this.agents.has(manifest.id))throw Error('Agent al geregistreerd: '+manifest.id);
    this.agents.set(manifest.id,{manifest,child:null,paused:false,blocked:null,crashes:[],heartbeat:null,lastAnalysis:null,status:'stopped',restartTimer:null,identity:null});
  }
  start(id){
    const a=this.agents.get(id);if(!a)throw Error('Onbekende agent');
    if(a.child)return;
    if(a.paused){return;}
    // Alle starten (handmatig, hervatten, automatische herstart) komen hier langs: vrijgave en eigenaarschap vóór de fork.
    const artifact=this.artifactOf(a),refused=this.gateOk(a,artifact);
    if(refused){a.blocked=null;a.gateWait=refused;this.log.write('warn',id,'Start geweigerd: '+refused);return;}
    a.gateWait=null;
    let identity;
    try{
      const cur=this.ownership.get(id);
      identity=cur?this.ownership.restart(id):this.ownership.claim(id);
    }catch(error){a.blocked='eigenaarschap: '+error.message;this.log.write('error',id,'Start geweigerd (fail-closed): '+error.message);return;}
    a.blocked=null;a.identity=identity;a.loadedArtifact=artifact;
    if(!this.timer&&this.gateCheckMs>0){this.timer=setInterval(()=>this.enforce(),this.gateCheckMs);this.timer.unref?.();}
    const child=this.spawn(path.resolve(this.root,a.manifest.entry),[],{env:{PATH:process.env.PATH,AGENT_ID:id,AGENT_EPOCH:String(identity.epoch),AGENT_FENCE:identity.fence,AGENT_SOURCE:a.manifest.source},stdio:['ignore','ignore','ignore','ipc']});
    a.child=child;a.status='starting';
    child.on('message',m=>{
      if(m&&m.type==='heartbeat'){a.heartbeat=this.clock();this.enforce();if(a.heartbeat-this.lastTouch>30000){this.lastTouch=a.heartbeat;try{this.ownership.touch();}catch{}}a.status='active';if(m.lastAnalysis)a.lastAnalysis=m.lastAnalysis;}
      if(m&&m.type==='fenced-check'){try{this.ownership.verify(id,m.epoch,m.fence);child.send({type:'fenced-ok'});}catch(e){a.blocked='fencing geweigerd: '+e.message;this.log.write('error',id,a.blocked);try{child.send({type:'fenced-rejected',reason:e.message});}catch{}a.stopRequested=true;child.kill('SIGTERM');}}
    });
    child.on('exit',(code,signal)=>{
      a.child=null;a.status='stopped';const now=this.clock();
      this.log.write(code===0&&!signal?'info':'warn',id,`Proces gestopt (code ${code}, signaal ${signal})`);
      if(a.paused||a.stopRequested){a.stopRequested=false;return;}
      a.crashes=a.crashes.filter(t=>now-t<this.crashWindowMs);a.crashes.push(now);
      if(a.crashes.length>this.maxCrashes){a.blocked='crashlus: '+a.crashes.length+' herstarts binnen '+Math.round(this.crashWindowMs/60000)+' min; handmatig hervatten';this.log.write('error',id,a.blocked);return;}
      const delay=this.baseDelayMs*2**Math.min(a.crashes.length-1,5);
      if(a.quiesced)return;a.restartTimer=setTimeout(()=>{a.restartTimer=null;this.start(id);},delay);a.restartTimer.unref?.();
    });
  }
  // Fencing geweigerd: de agent wordt gestopt en blijft geblokkeerd tot de eigenaar hem hervat.
  fenced(id,reason){const a=this.agents.get(id);if(!a)return;a.blocked='fencing geweigerd: '+reason;this.log.write('error',id,a.blocked);this.stop(id);}
  stop(id){const a=this.agents.get(id);if(!a)return;a.stopRequested=true;clearTimeout(a.restartTimer);a.restartTimer=null;if(a.child)a.child.kill('SIGTERM');}
  pause(id){const a=this.agents.get(id);a.paused=true;this.stop(id);this.log.write('info',id,'Gepauzeerd');}
  resume(id){const a=this.agents.get(id);a.paused=false;a.crashes=[];a.blocked=null;this.start(id);this.log.write('info',id,'Hervat');}
  // Overdracht: eerst stoppen (en het bewijs daarvan), dan pas bevestigen. Niet in te vullen door de aanroeper.
  async handover(id,newOwner,{ownerConfirmed=false,checkpointSha256=null}={}){
    const a=this.agents.get(id);if(!a)throw Error('Onbekende agent');
    this.ownership.beginHandover(id);
    const c=a.child;a.paused=true;this.stop(id);if(c)await new Promise(r=>c.once('exit',r));
    if(a.child!==null)throw Error('Proces is niet gestopt: overdracht afgebroken');
    try{return this.ownership.completeHandover(id,newOwner,{ownerConfirmed,checkpointSha256,agentStopped:true});}
    catch(e){this.ownership.cancelHandover(id);a.paused=false;throw e;}
  }
  // Onderhoudsprotocol voor een back-up: alle lopende agents stoppen (bewezen gestopt), daarna release() om ze te hervatten.
  async quiesce(){
    const running=[...this.agents].filter(([,a])=>a.child).map(([id])=>id);
    for(const id of running){const a=this.agents.get(id);a.quiesced=true;}
    await this.stopAll();
    if([...this.agents.values()].some(a=>a.child))throw Error('Niet alle agents zijn gestopt: back-up geweigerd');
    return async()=>{for(const id of running){const a=this.agents.get(id);a.quiesced=false;this.start(id);}};
  }
  stopAll(){const waits=[];for(const [id,a] of this.agents){const c=a.child;this.stop(id);if(c)waits.push(new Promise(r=>c.once('exit',r)));}return Promise.all(waits).then(()=>{if(this.timer&&![...this.agents.values()].some(x=>x.child)){}});}
  shutdown(){clearInterval(this.timer);this.timer=null;}
  status(id,now=this.clock()){
    const a=this.agents.get(id),own=this.ownership.get(id);
    const beat=a.heartbeat?new Date(a.heartbeat).toISOString():null;
    const h=health({status:a.status==='active'?'active':a.status,heartbeat:beat,lastAnalysis:a.lastAnalysis,consecutiveFailures:a.crashes.length},{now,staleAfterMs:this.staleAfterMs});
    const blocked=a.blocked||(this.ownership.quarantined?'platform in quarantaine ('+this.ownership.reasons.join(', ')+')':null);
    const gates=this.gateStatus(a,a.loadedArtifact??this.artifactOf(a)),state=resolveState({paused:a.paused,blocked,gates,gatesRequired:this.gatesRequired(a),healthState:h.state});
    return {agentId:id,name:a.manifest.name,version:a.manifest.version,coreVersion:a.manifest.coreVersion,level:a.manifest.level,source:a.manifest.source,state,stateLabel:LABELS[state],blockedReason:blocked,
      health:h,schedule:{intervalSec:a.manifest.schedule.intervalSec},lastAnalysis:a.lastAnalysis,gates,commit:a.manifest.commit||null,owner:own?{owner:own.owner,epoch:own.epoch,state:own.state}:null,
      permissions:a.manifest.effects.map(e=>({effect:e,allowed:true})),missing:[],advice:[]};
  }
  list(){return [...this.agents.keys()].map(id=>this.status(id));}
}
module.exports={Supervisor,resolveState,STATES,LABELS};
