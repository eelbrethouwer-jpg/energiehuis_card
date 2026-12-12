'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = Object.freeze({intervalMinutes:15,sensorMaxAgeMinutes:30,statusPort:8765,monthlyTargetEur:200,fixedMonthlyEur:0,simulation:true,features:{analysis:true,chargingAdvice:false,ai:false,deviceControl:false}});
function finite(value){
  if(value===null||value===undefined||typeof value==='boolean'||String(value).trim()===''||['unknown','unavailable','none','null'].includes(String(value).toLowerCase()))return null;
  const n=Number(String(value).trim().replace(',','.'));
  return Number.isFinite(n)?n:null;
}
function validateConfig(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Configuration object required');
  const c={...DEFAULTS,...raw,features:{...DEFAULTS.features,...raw.features}};
  if(!Number.isInteger(c.intervalMinutes)||c.intervalMinutes<1||c.intervalMinutes>1440)throw Error('intervalMinutes must be 1..1440');
  if(!Number.isFinite(c.sensorMaxAgeMinutes)||c.sensorMaxAgeMinutes<1||c.sensorMaxAgeMinutes>1440)throw Error('sensorMaxAgeMinutes must be 1..1440');
  if(!Number.isInteger(c.statusPort)||c.statusPort<1||c.statusPort>65535)throw Error('statusPort must be 1..65535');
  if(c.statusHost&&c.statusHost!=='127.0.0.1'&&!(c.statusHost==='0.0.0.0'&&c.statusAllowedPeer==='172.30.32.2'&&c.ingressPage===true))throw Error('Non-loopback status requires Home Assistant ingress peer restriction');
  if(!Number.isFinite(c.monthlyTargetEur)||c.monthlyTargetEur<=0||!Number.isFinite(c.fixedMonthlyEur)||c.fixedMonthlyEur<0)throw Error('Invalid financial settings');
  if(!c.entities||typeof c.entities!=='object')throw Error('entities required');
  for(const [key,id] of Object.entries(c.entities))if(typeof id!=='string'||(id&&!/^[a-z_]+\.[a-z0-9_]+$/.test(id)))throw Error(`Invalid entity: ${key}`);
  if(c.features.deviceControl)throw Error('Device control is unavailable in this read-only runtime');
  if(c.features.ai)throw Error('AI providers are unavailable in this runtime');
  if(!c.homeAssistantUrl||!/^https?:\/\//.test(c.homeAssistantUrl))throw Error('homeAssistantUrl required');
  return c;
}
function reading(states,id,now,maxAgeMs){
  if(!id)return {quality:'not_configured',value:null};
  const s=states[id];
  if(!s)return {quality:'missing',value:null,entityId:id};
  const value=finite(s.state);
  const stamp=Date.parse(s.last_reported||s.last_updated||s.last_changed||'');
  if(value===null)return {quality:'unavailable',value:null,entityId:id};
  if(!Number.isFinite(stamp)||stamp>now+60000||now-stamp>maxAgeMs)return {quality:'stale',value:null,entityId:id,lastSeen:Number.isFinite(stamp)?new Date(stamp).toISOString():null};
  return {quality:'measured',value,entityId:id,unit:s.attributes?.unit_of_measurement||null};
}
function powerWatts(r){
  if(r?.value===null||r?.value===undefined)return null;
  const unit=String(r.unit||'W').toLowerCase();
  return unit==='kw'?r.value*1000:unit==='w'?r.value:null;
}
function analyze(states,config,now=Date.now()){
  const maxAge=config.sensorMaxAgeMinutes*60000, r={};
  for(const [key,id] of Object.entries(config.entities))r[key]=reading(states,id,now,maxAge);
  const net=powerWatts(r.net), solar=powerWatts(r.solar), charger=powerWatts(r.charger), practice=powerWatts(r.practice), house=powerWatts(r.house);
  const imports=net===null?null:Math.max(0,net), exports=net===null?null:Math.max(0,-net);
  // The house template may include practice usage. Only derive a separated house when the submeter is configured and fresh.
  const separatedHouse=net!==null&&solar!==null&&charger!==null&&practice!==null?net+solar-charger-practice:null;
  const observations=[];
  for(const [key,value] of Object.entries(r))if(config.entities[key]&&value.quality!=='measured')observations.push({kind:'data_quality',severity:'warning',source:key,reason:value.quality});
  if(separatedHouse!==null&&separatedHouse< -150)observations.push({kind:'balance_mismatch',severity:'warning',watts:separatedHouse});
  if(imports!==null&&Number.isFinite(r.price?.value)&&r.price.value>=0.35&&imports>=2000)observations.push({kind:'expensive_import',severity:'info',watts:imports,priceEurKwh:r.price.value});
  if(exports!==null&&exports>=1000&&solar!==null&&solar>0&&charger!==null&&charger<100)observations.push({kind:'unused_solar',severity:'info',watts:exports});
  const costMonth=r.electricityCostMonth?.value??null;
  const gasMonth=r.gasCostMonth?.value??null;
  const knownMonthly=costMonth===null?null:costMonth+(gasMonth===null?0:gasMonth)+config.fixedMonthlyEur;
  return {at:new Date(now).toISOString(),readings:r,powerW:{net,solar,charger,practice,house:separatedHouse,houseTemplate:house,gridImport:imports,gridExport:exports},observations,costs:{electricityToday:r.electricityCostToday?.value??null,electricityMonth:costMonth,electricityYear:r.electricityCostYear?.value??null,gasMonth:gasMonth,fixedMonth:config.fixedMonthlyEur,knownMonthly,complete:costMonth!==null&&gasMonth!==null,targetEur:config.monthlyTargetEur}};
}
class JsonStore{
  constructor(file){this.file=path.resolve(file);this.data=null;}
  load(){
    try{this.data=JSON.parse(fs.readFileSync(this.file,'utf8'));}
    catch(e){if(e.code!=='ENOENT')throw e;this.data={schema:1,agent:{status:'stopped',heartbeat:null,lastAnalysis:null,nextAnalysis:null,error:null},observations:[],decisions:[],approvals:[]};}
    if(this.data.schema!==1)throw Error('Unsupported state schema');
    this.data.decisions ||= [];
    this.data.observations ||= [];
    this.data.approvals ||= [];
    this.data.outcomes ||= [];
    return this.data;
  }
  save(){
    fs.mkdirSync(path.dirname(this.file),{recursive:true});
    const tmp=`${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp,JSON.stringify(this.data,null,2)+'\n',{mode:0o600});
    fs.renameSync(tmp,this.file);
  }
  addObservation(item){this.data.observations.push(item);this.data.observations=this.data.observations.slice(-500);this.save();}
  addDecision(item){this.data.decisions.push(item);this.data.decisions=this.data.decisions.slice(-200);this.save();}
  addDecisionOnce(item){if(this.data.decisions.some(x=>x.id===item.id))return false;this.addDecision(item);return true;}
  review(id,choice,at=Date.now()){
    if(!['approved','rejected','later'].includes(choice))throw Error('Invalid choice');
    const decision=this.data.decisions.find(x=>x.id===id);
    if(!decision)throw Error('Decision not found');
    if(decision.expiresAt&&Date.parse(decision.expiresAt)<=at)throw Error('Decision expired');
    if(this.data.approvals.some(x=>x.id===id&&x.choice!=='later'))throw Error('Already reviewed');
    const record={id,choice,at:new Date(at).toISOString()};this.data.approvals.push(record);this.save();return record;
  }
}
function acquireLock(stateFile){
  const file=path.resolve(stateFile)+'.lock';
  fs.mkdirSync(path.dirname(file),{recursive:true});
  for(let attempt=0;attempt<2;attempt++){
    try{
      const handle=fs.openSync(file,'wx',0o600);
      fs.writeFileSync(handle,String(process.pid));fs.closeSync(handle);
      let released=false;
      return ()=>{if(released)return;released=true;try{if(fs.readFileSync(file,'utf8')===String(process.pid))fs.unlinkSync(file);}catch(error){if(error.code!=='ENOENT')throw error;}};
    }catch(error){
      if(error.code!=='EEXIST')throw error;
      let pid=null;try{pid=Number(fs.readFileSync(file,'utf8'));}catch(_){}
      if(!Number.isInteger(pid)||pid<=0)throw Error('Agent lock is held');
      if(Number.isInteger(pid)&&pid>0){try{process.kill(pid,0);throw Error(`Agent already running (PID ${pid})`);}catch(e){if(e.code!=='ESRCH')throw e;}}
      if(attempt===1)throw Error('Agent lock is held');
      try{fs.unlinkSync(file);}catch(e){if(e.code!=='ENOENT')throw e;}
    }
  }
}
class HomeAssistantReader{
  constructor(url,token,fetcher=fetch,{timeoutMs=20000,retryDelayMs=1000}={}){this.url=url.replace(/\/$/,'');this.token=token;this.fetcher=fetcher;this.timeoutMs=timeoutMs;this.retryDelayMs=retryDelayMs;}
  async states(){
    if(!this.token)throw Error('HA_TOKEN is required');
    for(let attempt=0;attempt<2;attempt++){
      try{
        const response=await this.fetcher(`${this.url}/api/states`,{method:'GET',headers:{Authorization:`Bearer ${this.token}`},signal:AbortSignal.timeout(this.timeoutMs)});
        if(!response.ok){
          if(attempt===0&&[502,503,504].includes(response.status)){await new Promise(resolve=>setTimeout(resolve,this.retryDelayMs));continue;}
          throw Error(`Home Assistant HTTP ${response.status}`);
        }
        const rows=await response.json();if(!Array.isArray(rows))throw Error('Invalid HA states response');
        return Object.fromEntries(rows.filter(x=>x&&typeof x.entity_id==='string').map(x=>[x.entity_id,x]));
      }catch(error){
        if(attempt===1||!(error.name==='AbortError'||error.name==='TimeoutError'||error instanceof TypeError))throw error;
        await new Promise(resolve=>setTimeout(resolve,this.retryDelayMs));
      }
    }
  }
}
class EnergyAgent{
  constructor({config,reader,store,clock=()=>Date.now(),logger=console}){
    this.config=config;this.reader=reader;this.store=store;this.clock=clock;this.logger=logger;this.timer=null;this.eventTimer=null;this.inflight=null;this.eventInflight=null;this.lastSignature=null;this.lastEventSignature=null;this.lastEventErrorAt=0;this.stopped=false;
    if(!store.data)store.load();
  }
  async run(trigger='scheduled',snapshot=null){
    if(this.inflight)return this.inflight;
    this.inflight=this._run(trigger,snapshot).finally(()=>{this.inflight=null;});
    return this.inflight;
  }
  async _run(trigger,snapshot){
    const now=this.clock(),agent=this.store.data.agent;
    agent.status='running';agent.heartbeat=new Date(now).toISOString();agent.error=null;this.store.save();
    try{
      if(!this.config.features.analysis)throw Error('Analysis disabled');
      const states=snapshot||await this.reader.states();
      const result=analyze(states,this.config,this.clock());
      const {estimateCosts,compareCharging}=require('./planning.cjs');
      result.forecast=estimateCosts({electricityMonth:result.costs.electricityMonth,gasMonth:result.costs.gasMonth,fixedMonthly:this.config.fixedMonthlyEur,target:this.config.monthlyTargetEur,asOf:this.clock()});
      if(this.config.features.chargingAdvice&&this.config.chargingScenario){
        try{result.charging=compareCharging(this.config.chargingScenario);}
        catch(error){result.charging={kind:'unavailable',reason:error.message};}
      }
      const {adviceFrom,savingsSummary}=require('./intelligence.cjs');
      for(const proposal of adviceFrom(result,this.config))this.store.addDecisionOnce(proposal);
      result.savings=savingsSummary(this.store.data.decisions,this.store.data.outcomes);
      const signature=JSON.stringify(result.observations);
      if(signature!==this.lastSignature){for(const observation of result.observations)this.store.addObservation({at:result.at,trigger,...observation});this.lastSignature=signature;}
      agent.status=this.stopped?'stopped':'active';agent.lastAnalysis=result.at;agent.heartbeat=result.at;agent.nextAnalysis=this.stopped?null:new Date(this.clock()+this.config.intervalMinutes*60000).toISOString();agent.error=null;
      this.store.data.latest=result;this.store.save();return result;
    }catch(error){agent.status='error';agent.error=String(error.message||error);agent.heartbeat=new Date(this.clock()).toISOString();agent.nextAnalysis=new Date(this.clock()+this.config.intervalMinutes*60000).toISOString();this.store.save();this.logger.error('Energy Agent:',agent.error);throw error;}
  }
  async checkEvents(){
    if(this.eventInflight||this.inflight)return null;
    this.eventInflight=(async()=>{
      const states=await this.reader.states();
      this.lastEventErrorAt=0;
      const keys=['net','solar','charger','price'];
      const signature=JSON.stringify(keys.map(k=>[k,this.config.entities[k]&&states[this.config.entities[k]]?.state]));
      if(this.lastEventSignature===null){this.lastEventSignature=signature;return null;}
      if(signature===this.lastEventSignature){this.store.data.agent.heartbeat=new Date(this.clock()).toISOString();this.store.save();return null;}
      this.lastEventSignature=signature;
      return this.run('sensor_change',states);
    })().catch(error=>{
      const now=this.clock();
      if(!this.lastEventErrorAt||now-this.lastEventErrorAt>=300000){this.logger.error('Energy Agent event check:',error.message);this.lastEventErrorAt=now;}
      return null;
    }).finally(()=>{this.eventInflight=null;});
    return this.eventInflight;
  }
  start(){
    if(this.timer)return;
    this.stopped=false;
    if(!this.config.features.analysis){this.store.data.agent.status='paused';this.store.data.agent.nextAnalysis=null;this.store.save();return;}
    this.store.data.agent.status='starting';this.store.save();
    this.run('startup').catch(()=>{});
    this.timer=setInterval(()=>this.run('scheduled').catch(()=>{}),this.config.intervalMinutes*60000);
    this.eventTimer=setInterval(()=>this.checkEvents(),60000);
  }
  stop(){this.stopped=true;if(this.timer)clearInterval(this.timer);if(this.eventTimer)clearInterval(this.eventTimer);this.timer=null;this.eventTimer=null;this.store.data.agent.status='stopped';this.store.data.agent.nextAnalysis=null;this.store.save();}
}
module.exports={finite,validateConfig,reading,analyze,JsonStore,acquireLock,HomeAssistantReader,EnergyAgent};
