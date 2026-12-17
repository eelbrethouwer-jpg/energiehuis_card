'use strict';
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const dns = require('node:dns');
const {writeJsonAtomic,readJson,checkState,preserve,list,StateError}=require('./core/store.cjs');
const {forecastEntry,forecastMonthKey}=require('./energy/forecast.cjs');
const {acquire,withLock}=require('./core/lock.cjs');
const {AuditLog}=require('./core/audit.cjs');
const approvalEngine=require('./core/approvals.cjs');
const {Scheduler}=require('./core/scheduler.cjs');
const {PROVIDERS,summarize}=require('./core/ai-provider.cjs');
const {ToolRegistry}=require('./core/policy.cjs');

const DEFAULTS = Object.freeze({intervalMinutes:15,sensorMaxAgeMinutes:30,costSensorMaxAgeMinutes:360,statusPort:8765,monthlyTargetEur:200,fixedMonthlyEur:0,fixedCostsIncludedInSensors:false,simulation:true,features:{analysis:true,chargingAdvice:false,ai:false,deviceControl:false},
  charging:{enabled:false,socMaxAgeMinutes:180,departureTime:'07:00',sessionKwh:[30,40],maxChargeKw:null,efficiency:0.9,exportValueEurKwh:null,useObservedPower:true,batteryKwh:null,targetSoc:null},
  historyRetentionDays:90,historyBackfillDays:0,approvalsUi:false,aiProvider:'none'});
function finite(value){
  if(value===null||value===undefined||typeof value==='boolean'||String(value).trim()===''||['unknown','unavailable','none','null'].includes(String(value).toLowerCase()))return null;
  const n=Number(String(value).trim().replace(',','.'));
  return Number.isFinite(n)?n:null;
}
// Onversleuteld HTTP alleen naar het eigen netwerk, anders reist het token leesbaar over internet.
function trustedLocalHost(host){
  if(host.startsWith('['))return /^\[(::1|f[cd][0-9a-f]{2}:|fe80:)/.test(host);
  const ip=/^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if(ip){const [a,b]=[Number(ip[1]),Number(ip[2])];return a===10||a===127||(a===192&&b===168)||(a===172&&b>=16&&b<=31)||(a===169&&b===254)||(a===100&&b>=64&&b<=127);}
  return !host.includes('.')||/\.(local|lan|localhost|home\.arpa)$/.test(host);
}
// Controle van de werkelijke verbinding: een naam zegt niets, het adres waarheen verbonden wordt wel.
function privateAddress(address){
  const mapped=/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if(mapped)return privateAddress(mapped[1]);
  if(net.isIPv4(address))return trustedLocalHost(address);
  return address==='::1'||/^(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/i.test(address);
}
const outside=()=>Object.assign(Error('Home Assistant-adres ligt niet in het eigen netwerk; geen token verzonden over HTTP'),{name:'DestinationError'});
// HTTP naar Home Assistant: de naam wordt bij het verbinden opgezocht en alleen een eigen adres wordt gebruikt.
// Doorverwijzingen worden door node:http nooit gevolgd.
function guardedFetch(lookup=dns.lookup){
  const guard=(host,options,callback)=>lookup(host,{...options,all:true},(error,found,family)=>{
    if(error)return callback(error);
    const list=Array.isArray(found)?found:[{address:found,family}];
    if(!list.length||list.some(x=>!privateAddress(x.address)))return callback(outside());
    return options?.all?callback(null,list):callback(null,list[0].address,list[0].family);
  });
  return (url,{method,headers,signal})=>new Promise((resolve,reject)=>{
    const target=new URL(url),host=target.hostname.replace(/^\[|\]$/g,'');
    if(net.isIP(host)&&!privateAddress(host))return reject(outside());
    const fail=error=>reject(error.name==='DestinationError'||error.name==='AbortError'||error.name==='TimeoutError'?error:new TypeError('fetch failed: '+(error.code||error.message)));
    const request=http.request(target,{method,headers,signal,lookup:guard,agent:false},response=>{
      const chunks=[];
      response.on('data',chunk=>chunks.push(chunk)).on('error',fail).on('end',()=>resolve({
        ok:response.statusCode>=200&&response.statusCode<300,status:response.statusCode,json:async()=>JSON.parse(Buffer.concat(chunks).toString('utf8'))}));
    });
    request.on('error',fail);request.end();
  });
}
function checkHomeAssistantUrl(value,allowInsecureHosts=[]){
  let url;try{url=new URL(value);}catch{throw Error('homeAssistantUrl required');}
  if(!['http:','https:'].includes(url.protocol))throw Error('homeAssistantUrl required');
  if(url.username||url.password||url.search||url.hash)throw Error('homeAssistantUrl may not contain credentials, query or fragment');
  if(url.protocol==='http:'&&!trustedLocalHost(url.hostname)&&!(Array.isArray(allowInsecureHosts)&&allowInsecureHosts.includes(url.hostname)))throw Error('homeAssistantUrl: use https outside the local network');
}
function validateConfig(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Configuration object required');
  const c={...DEFAULTS,...raw,features:{...DEFAULTS.features,...raw.features},charging:{...DEFAULTS.charging,...raw.charging}};
  if(!Number.isInteger(c.intervalMinutes)||c.intervalMinutes<1||c.intervalMinutes>1440)throw Error('intervalMinutes must be 1..1440');
  if(!Number.isFinite(c.sensorMaxAgeMinutes)||c.sensorMaxAgeMinutes<1||c.sensorMaxAgeMinutes>1440)throw Error('sensorMaxAgeMinutes must be 1..1440');
  if(!Number.isFinite(c.costSensorMaxAgeMinutes)||c.costSensorMaxAgeMinutes<1||c.costSensorMaxAgeMinutes>2880)throw Error('costSensorMaxAgeMinutes must be 1..2880');
  if(!Number.isInteger(c.statusPort)||c.statusPort<1||c.statusPort>65535)throw Error('statusPort must be 1..65535');
  if(c.statusHost&&c.statusHost!=='127.0.0.1'&&!(c.statusHost==='0.0.0.0'&&c.statusAllowedPeer==='172.30.32.2'&&c.ingressPage===true))throw Error('Non-loopback status requires Home Assistant ingress peer restriction');
  if(!Number.isFinite(c.monthlyTargetEur)||c.monthlyTargetEur<=0||!Number.isFinite(c.fixedMonthlyEur)||c.fixedMonthlyEur<0)throw Error('Invalid financial settings');
  if(!c.entities||typeof c.entities!=='object')throw Error('entities required');
  for(const [key,id] of Object.entries(c.entities))if(typeof id!=='string'||(id&&!/^[a-z_]+\.[a-z0-9_]+$/.test(id)))throw Error(`Invalid entity: ${key}`);
  if(c.features.deviceControl)throw Error('Device control is unavailable in this read-only runtime');
  if(c.features.ai)throw Error('AI providers are unavailable in this runtime');
  const ch=c.charging;
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(ch.departureTime))throw Error('charging.departureTime must be HH:MM');
  if(!Array.isArray(ch.sessionKwh)||!ch.sessionKwh.length||ch.sessionKwh.length>4||ch.sessionKwh.some(x=>!Number.isFinite(x)||x<=0||x>100))throw Error('charging.sessionKwh must be 1..4 values up to 100');
  if(ch.maxChargeKw!==null&&(!Number.isFinite(ch.maxChargeKw)||ch.maxChargeKw<=0||ch.maxChargeKw>22))throw Error('charging.maxChargeKw must be 0..22 or null');
  if(ch.batteryKwh!==null&&(!Number.isFinite(ch.batteryKwh)||ch.batteryKwh<20||ch.batteryKwh>120))throw Error('charging.batteryKwh must be 20..120 or null');
  if(ch.targetSoc!==null&&(!Number.isFinite(ch.targetSoc)||ch.targetSoc<20||ch.targetSoc>100))throw Error('charging.targetSoc must be 20..100 or null');
  if(!Number.isFinite(ch.socMaxAgeMinutes)||ch.socMaxAgeMinutes<1||ch.socMaxAgeMinutes>1440)throw Error('charging.socMaxAgeMinutes must be 1..1440');
  if(typeof ch.useObservedPower!=='boolean')throw Error('charging.useObservedPower must be true or false');
  if(!Number.isFinite(ch.efficiency)||ch.efficiency<=0||ch.efficiency>1)throw Error('charging.efficiency must be 0..1');
  if(ch.exportValueEurKwh!==null&&!Number.isFinite(ch.exportValueEurKwh))throw Error('charging.exportValueEurKwh must be a number or null');
  if(!Number.isInteger(c.historyRetentionDays)||c.historyRetentionDays<7||c.historyRetentionDays>400)throw Error('historyRetentionDays must be 7..400');
  if(!Number.isInteger(c.historyBackfillDays)||c.historyBackfillDays<0||c.historyBackfillDays>30)throw Error('historyBackfillDays must be 0..30');
  if(!Object.prototype.hasOwnProperty.call(PROVIDERS,c.aiProvider))throw Error('Only the local AI providers none and mock exist');
  checkHomeAssistantUrl(c.homeAssistantUrl,c.allowInsecureHosts);
  return c;
}
// Perioden: een "vandaag/maand/jaar"-teller die voor het laatst in een VORIGE periode is gerapporteerd, is nooit actueel (resetmoment), ook niet als hij recent genoeg lijkt.
const PERIOD={electricityCostToday:'day',gasToday:'day',waterToday:'day',electricityCostMonth:'month',gasCostMonth:'month',electricityCostYear:'year'};
const COST_KEYS=new Set(Object.keys(PERIOD));
const periodKey=(ms,period)=>{const d=require('./energy/time.cjs').dateKey(ms);return period==='day'?d:period==='month'?d.slice(0,7):d.slice(0,4);};
function reading(states,id,now,maxAgeMs,period){
  if(!id)return {quality:'not_configured',value:null};
  const s=states[id];
  if(!s)return {quality:'missing',value:null,entityId:id};
  const value=finite(s.state);
  const stamp=Date.parse(s.last_reported||s.last_updated||s.last_changed||'');
  if(value===null)return {quality:'unavailable',value:null,entityId:id};
  if(!Number.isFinite(stamp)||stamp>now+60000||now-stamp>maxAgeMs)return {quality:'stale',value:null,entityId:id,lastSeen:Number.isFinite(stamp)?new Date(stamp).toISOString():null};
  if(period&&periodKey(stamp,period)!==periodKey(now,period))return {quality:'stale',value:null,entityId:id,lastSeen:new Date(stamp).toISOString(),reason:'previous_period'};
  return {quality:'measured',value,entityId:id,unit:s.attributes?.unit_of_measurement||null,measuredAt:new Date(stamp).toISOString()};
}
function powerWatts(r){
  if(r?.value===null||r?.value===undefined)return null;
  const unit=String(r.unit||'W').toLowerCase();
  return unit==='kw'?r.value*1000:unit==='w'?r.value:null;
}
function analyze(states,config,now=Date.now()){
  const maxAge=config.sensorMaxAgeMinutes*60000, costAge=Math.max(config.costSensorMaxAgeMinutes||360,config.sensorMaxAgeMinutes)*60000, socAge=(config.charging?.socMaxAgeMinutes||180)*60000, r={};
  // Vermogens en prijs: kort (sensorMaxAgeMinutes). Kosten-/tellersensoren melden alleen bij verandering: langer (costSensorMaxAgeMinutes) maar nooit over een periodegrens. Auto-SoC: charging.socMaxAgeMinutes.
  for(const [key,id] of Object.entries(config.entities))r[key]=reading(states,id,now,COST_KEYS.has(key)?costAge:key==='cupraSoc'?socAge:maxAge,PERIOD[key]);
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
  const fixed=config.fixedCostsIncludedInSensors?0:config.fixedMonthlyEur;
  const knownMonthly=costMonth===null?null:costMonth+(gasMonth===null?0:gasMonth)+fixed;
  return {at:new Date(now).toISOString(),readings:r,powerW:{net,solar,charger,practice,house:separatedHouse,houseTemplate:house,gridImport:imports,gridExport:exports},observations,costs:{electricityToday:r.electricityCostToday?.value??null,electricityMonth:costMonth,electricityYear:r.electricityCostYear?.value??null,gasMonth:gasMonth,fixedMonth:config.fixedMonthlyEur,fixedIncludedInSensors:config.fixedCostsIncludedInSensors===true,knownMonthly,complete:costMonth!==null&&gasMonth!==null,targetEur:config.monthlyTargetEur}};
}
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const entry=v=>object(v)&&typeof v.id==='string';
const agentState=()=>({status:'stopped',heartbeat:null,lastAnalysis:null,nextAnalysis:null,error:null});
const maybe=v=>v===undefined||v===null||typeof v==='string';
const agentOk=v=>object(v)&&(v.status===undefined||typeof v.status==='string')&&['heartbeat','lastAnalysis','nextAnalysis','error','recoveredFromCorruptStateAt','recoveredFromInvalidStateAt'].every(k=>maybe(v[k]));
const outcomeOk=v=>entry(v)&&['actualCostEur','chargedKwh'].every(k=>v[k]===undefined||v[k]===null||Number.isFinite(v[k]))&&['followed','reason','departAt'].every(k=>maybe(v[k]));
// Geneste velden waarop de code vertrouwt, worden mee gecontroleerd.
const text=v=>v===undefined||v===null||typeof v==='string';
const decisionEntry=v=>entry(v)&&text(v.createdAt)&&text(v.expiresAt)&&text(v.departAt)&&(v.kind!=='charge_plan'||(Array.isArray(v.blocks)&&v.blocks.every(b=>object(b)&&typeof b.start==='string'&&typeof b.end==='string')));
const approvalEntry=v=>entry(v)&&approvalEngine.CHOICES.includes(v.choice)&&typeof v.at==='string';
const forecastOk=([key,x])=>forecastMonthKey(key)&&forecastEntry(x);
const memoryShape={empty:()=>({}),valid:v=>object(v)&&(v.forecasts===undefined||(object(v.forecasts)&&Object.entries(v.forecasts).every(forecastOk))),
  keep:v=>{if(!object(v))return {};const {forecasts,...rest}=v;return object(forecasts)?{...rest,forecasts:Object.fromEntries(Object.entries(forecasts).filter(forecastOk))}:rest;}};
const latestShape={empty:()=>undefined,valid:v=>object(v)&&(v.observations===undefined||(Array.isArray(v.observations)&&v.observations.every(object))),keep:()=>undefined};
const SHAPE={latest:latestShape,agent:{empty:agentState,valid:agentOk},observations:list(),decisions:list(decisionEntry),approvals:list(approvalEntry),outcomes:list(outcomeOk),memory:memoryShape};
// Velden die oudere versies niet schreven; hun ontbreken is geen beschadiging.
const OPTIONAL=new Set(['approvals','outcomes','memory','latest']);
const union=(disk,mine,key)=>{const seen=new Map(disk.map(x=>[key(x),x]));for(const item of mine){const known=seen.get(key(item));if(!known)seen.set(key(item),item);else if(item.supersededBy&&!known.supersededBy)known.supersededBy=item.supersededBy;}return [...seen.values()];};
const approvalKey=x=>`${x.id}|${x.choice}|${x.at}`;
// Alle schrijfacties lopen via één transactie onder een bestandslock: lezen, samenvoegen, schrijven.
// Lijsten op schijf zijn leidend, zodat de service en een apart reviewproces elkaar niet overschrijven.
class JsonStore{
  constructor(file){this.file=path.resolve(file);this.data=null;}
  #read(){
    const none={};
    const raw=readJson(this.file,none);
    if(raw===none)return null;
    const checked=checkState(raw,{schema:1,shape:SHAPE,label:'state'});
    if(checked.invalid.length)throw new StateError('Invalid state: '+checked.invalid.join(', '),'invalid');
    return checked;
  }
  load(){
    const checked=this.#read();
    this.data=checked?checked.data:checkState({schema:1},{schema:1,shape:SHAPE,label:'state'}).data;
    return this.data;
  }
  // Alleen de achtergrondservice gebruikt dit: beschadigde of onvolledige opslag wordt bewaard en hersteld.
  // Een onbekend (toekomstig) schema wordt nooit aangeraakt.
  loadOrRecover(clock=()=>Date.now()){
    return withLock(this.file+'.txn',()=>{
      let recovered=null,checked=null;
      const none={};let raw=none;
      try{raw=readJson(this.file,none);}
      catch(error){
        if(!(error instanceof SyntaxError))throw error;
        fs.renameSync(this.file,`${this.file}.corrupt-${clock()}`);recovered='recoveredFromCorruptStateAt';
      }
      if(raw!==none){
        checked=checkState(raw,{schema:1,shape:SHAPE,label:'state'});
        if(checked.invalid.length||checked.missing.some(key=>!OPTIONAL.has(key))){preserve(this.file,'invalid',clock);recovered='recoveredFromInvalidStateAt';}
      }
      this.data=checked?checked.data:checkState({schema:1},{schema:1,shape:SHAPE,label:'state'}).data;
      if(recovered){this.data.agent={...agentState(),...this.data.agent,[recovered]:new Date(clock()).toISOString()};writeJsonAtomic(this.file,this.data);}
      return this.data;
    });
  }
  // change(data) past de actuele toestand aan. Scalaire velden van dit proces blijven van dit proces.
  #commit(change){
    return withLock(this.file+'.txn',assertOwned=>{
      const disk=this.#read()?.data;
      if(disk){
        const mine=this.data;
        const approvals=[...disk.approvals];
        for(const record of mine.approvals)if(!approvals.some(x=>approvalKey(x)===approvalKey(record))&&!approvals.some(x=>x.id===record.id&&x.choice!=='later'))approvals.push(record);
        mine.approvals=approvals;
        mine.decisions=union(disk.decisions,mine.decisions,x=>x.id).slice(-200);
        mine.outcomes=union(disk.outcomes,mine.outcomes,x=>x.id).slice(-200);
        mine.observations=union(disk.observations,mine.observations,x=>JSON.stringify(x)).slice(-500);
      }
      const result=change?change(this.data):undefined;
      assertOwned();
      writeJsonAtomic(this.file,this.data);
      return result;
    });
  }
  save(){this.#commit();}
  addObservation(item){this.#commit(data=>{data.observations=[...data.observations,item].slice(-500);});}
  addDecision(item){this.#commit(data=>{data.decisions=[...data.decisions,item].slice(-200);});}
  addDecisionOnce(item){
    return this.#commit(data=>{
      if(data.decisions.some(x=>x.id===item.id))return false;
      if(item.slotKey){
        const current=data.decisions.filter(x=>x.slotKey===item.slotKey&&!x.supersededBy).at(-1);
        // Kleine prijsverschillen leveren geen nieuwe versie van hetzelfde voorstel op.
        if(current&&Math.abs(current.expectedCostEur-item.expectedCostEur)<0.1)return false;
        if(current)current.supersededBy=item.id;
      }
      data.decisions=[...data.decisions,item].slice(-200);
      return true;
    });
  }
  addOutcome(item){
    return this.#commit(data=>{
      if(data.outcomes.some(x=>x.id===item.id))return false;
      data.outcomes=[...data.outcomes,item].slice(-200);return true;
    });
  }
  // Een beoordeling schrijft uitsluitend de beoordeling: de rest van het bestand blijft zoals op schijf.
  review(id,choice,at=Date.now(),options={}){
    return withLock(this.file+'.txn',assertOwned=>{
      const data=this.#read()?.data??this.data;
      const before=data.approvals.length;
      const record=approvalEngine.review(data,id,choice,at,options);
      if(data.approvals.length!==before){assertOwned();writeJsonAtomic(this.file,data);}
      if(this.data&&this.data!==data){this.data.approvals=data.approvals;this.data.decisions=data.decisions;}
      return record;
    });
  }
}
// Eén service per statebestand; een levende eigenaar wordt nooit verdrongen.
function acquireLock(stateFile){return acquire(path.resolve(stateFile)+'.lock').release;}
class HomeAssistantReader{
  constructor(url,token,fetcher=null,{timeoutMs=20000,retryDelayMs=1000,lookup}={}){this.url=url.replace(/\/$/,'');this.token=typeof token==='string'?token.trim():token;this.fetcher=fetcher||(/^http:/i.test(url)?guardedFetch(lookup):fetch);this.timeoutMs=timeoutMs;this.retryDelayMs=retryDelayMs;}
  #check(){
    if(!this.token)throw Error('HA_TOKEN is required');
    // Een token met spaties of regeleinden zou letterlijk in de foutmelding van de HTTP-laag belanden.
    if(!/^[\x21-\x7e]+$/.test(this.token))throw Error('HA_TOKEN contains invalid characters');
  }
  // Uitsluitend GET, en nooit een doorverwijzing volgen: het token gaat alleen naar het ingestelde adres.
  #get(url,timeoutMs){return this.fetcher(url,{method:'GET',redirect:'manual',headers:{Authorization:`Bearer ${this.token}`},signal:AbortSignal.timeout(timeoutMs)});}
  #clean(error){
    const message=String(error?.message||error).split(this.token).join('[token]').replace(/Bearer\s+\S+/g,'Bearer [token]');
    return Object.assign(Error(message),{name:error?.name||'Error'});
  }
  async #rows(response,label){
    let rows;try{rows=await response.json();}catch{throw Error(`Invalid HA ${label} response`);}
    if(!Array.isArray(rows))throw Error(`Invalid HA ${label} response`);
    return rows;
  }
  // Recorderhistorie. Eén dag per aanvraag.
  async history(entityIds,start,end){
    this.#check();
    try{
      const query=new URLSearchParams({filter_entity_id:entityIds.join(','),end_time:new Date(end).toISOString()});
      const response=await this.#get(`${this.url}/api/history/period/${encodeURIComponent(new Date(start).toISOString())}?${query}&minimal_response&no_attributes`,this.timeoutMs*3);
      if(!response.ok)throw Error(`Home Assistant HTTP ${response.status}`);
      return (await this.#rows(response,'history')).filter(Array.isArray);
    }catch(error){throw this.#clean(error);}
  }
  async states(){
    this.#check();
    for(let attempt=0;attempt<2;attempt++){
      try{
        const response=await this.#get(`${this.url}/api/states`,this.timeoutMs);
        if(!response.ok){
          if(attempt===0&&[502,503,504].includes(response.status)){await new Promise(resolve=>setTimeout(resolve,this.retryDelayMs));continue;}
          throw Error(`Home Assistant HTTP ${response.status}`);
        }
        const rows=await this.#rows(response,'states');
        return Object.fromEntries(rows.filter(x=>x&&typeof x.entity_id==='string').map(x=>[x.entity_id,x]));
      }catch(error){
        if(attempt===1||!(error.name==='AbortError'||error.name==='TimeoutError'||error instanceof TypeError))throw this.#clean(error);
        await new Promise(resolve=>setTimeout(resolve,this.retryDelayMs));
      }
    }
  }
}
class EnergyAgent{
  constructor({config,reader,store,clock=()=>Date.now(),logger=console,history=null,audit=null}){
    const {History,historyFile}=require('./energy/history.cjs');
    this.config=config;this.reader=reader;this.store=store;this.clock=clock;this.logger=logger;this.scheduler=null;this.inflight=null;this.eventInflight=null;this.backfillInflight=null;this.lastSignature=null;this.lastEventSignature=null;this.signatureOf=list=>JSON.stringify((list||[]).map(o=>[o.kind,o.source||null,o.reason||null]));this.lastEventErrorAt=0;this.stopped=false;
    if(!store.data)store.load();
    this.lastSignature=this.signatureOf(store.data.latest?.observations);
    this.history=history||new History(store.file?historyFile(store.file):null,{retentionDays:config.historyRetentionDays||90,clock});
    this.audit=audit||(store.file?new AuditLog(store.file.replace(/\.json$/i,'')+'.audit.jsonl',{clock}):null);
    this.tools=new ToolRegistry({agentId:'energy',audit:this.audit});
    this.tools.register('ha.states',{effect:'read',description:'Home Assistant-toestanden lezen (GET)',run:()=>this.reader.states()});
    this.tools.register('ha.history',{effect:'read',description:'Recorderhistorie lezen (GET)',run:(...args)=>this.reader.history(...args)});
    this.tools.register('memory.save',{effect:'local_write',description:'Eigen geheugen opslaan',run:()=>{this.history.save({minIntervalMs:600000});this.store.save();}});
    this.tools.register('advice.propose',{effect:'propose',description:'Voorstel ter beoordeling vastleggen',run:item=>{const added=this.store.addDecisionOnce(item);if(added)this.audit?.append({type:'proposal',agent:'energy',id:item.id,kind:item.kind});return added;}});
    this.tools.register('charger.control',{effect:'physical',description:'Niet beschikbaar: laden bedienen',run:()=>{}});
  }
  async run(trigger='scheduled',snapshot=null){
    if(this.inflight)return this.inflight;
    this.inflight=this._run(trigger,snapshot).finally(()=>{this.inflight=null;});
    return this.inflight;
  }
  async _run(trigger,snapshot){
    const now=this.clock(),agent=this.store.data.agent;
    try{
      agent.status='running';agent.heartbeat=new Date(now).toISOString();agent.error=null;this.store.save();
      if(!this.config.features.analysis)throw Error('Analysis disabled');
      const states=snapshot||await this.tools.invoke('ha.states');
      const result=analyze(states,this.config,this.clock());
      const {estimateCosts,compareCharging}=require('./planning.cjs');
      result.forecast=estimateCosts({electricityMonth:result.costs.electricityMonth,gasMonth:result.costs.gasMonth,fixedMonthly:this.config.fixedCostsIncludedInSensors?0:this.config.fixedMonthlyEur,target:this.config.monthlyTargetEur,asOf:this.clock()});
      if(this.config.features.chargingAdvice&&this.config.chargingScenario){
        try{result.charging=compareCharging(this.config.chargingScenario);}
        catch(error){result.charging={kind:'unavailable',reason:error.message};}
      }
      this.enrich(result,states);
      const {adviceFrom,savingsSummary}=require('./intelligence.cjs');
      for(const proposal of adviceFrom(result,this.config))this.tools.invoke('advice.propose',proposal);
      result.savings=savingsSummary(this.store.data.decisions,this.store.data.outcomes);
      result.summary=await summarize(this.config.aiProvider||'none',result.observations.map(o=>o.kind),{month:result.at.slice(0,7)});
      const signature=this.signatureOf(result.observations);
      if(signature!==this.lastSignature){for(const observation of result.observations)this.store.addObservation({at:result.at,trigger,...observation});this.lastSignature=signature;}
      agent.status=this.stopped?'stopped':'active';agent.lastAnalysis=result.at;agent.heartbeat=result.at;agent.nextAnalysis=this.stopped?null:new Date(this.clock()+this.config.intervalMinutes*60000).toISOString();agent.error=null;agent.consecutiveFailures=0;
      this.store.data.latest=result;this.tools.invoke('memory.save');return result;
    }catch(error){
      agent.status='error';agent.error=String(error.message||error);agent.heartbeat=new Date(this.clock()).toISOString();
      agent.consecutiveFailures=(agent.consecutiveFailures||0)+1;
      agent.nextAnalysis=new Date(this.clock()+Math.min(this.config.intervalMinutes,2**Math.min(agent.consecutiveFailures-1,10))*60000).toISOString();
      try{if(agent.consecutiveFailures===1)this.audit?.append({type:'analysis_failed',agent:'energy',trigger,error:agent.error});this.store.save();}catch(saveError){this.logger.error('Energy Agent state:',saveError.message);}
      this.logger.error('Energy Agent:',agent.error);throw error;
    }
  }
  // Deterministische verrijking. Een fout in een onderdeel stopt de basisanalyse niet, maar blijft zichtbaar.
  enrich(result,states){
    const now=Date.parse(result.at),part=(name,fn)=>{try{result[name]=fn();}catch(error){result[name]={status:'failed',quality:'failed',reason:error.message};this.logger.error(`Energy Agent ${name}:`,error.message);}};
    part('historyStatus',()=>{this.history.record(result);this.history.prune(now);return {status:'ok',hours:Object.keys(this.history.data.hours).length,backfilledAt:this.history.data.backfilledAt};});
    part('patterns',()=>require('./energy/patterns.cjs').analyzePatterns(this.history,{...result.powerW,house:require('./energy/history.cjs').houseValue(result)},now));
    part('priceValidation',()=>require('./energy/price-validation.cjs').validatePriceEntity(states[this.config.entities.price],now,{maxAgeMinutes:this.config.charging.priceMaxAgeMinutes||120}));
    const cupra=result.readings?.cupraSoc,pn=require('./energy/cupra.cjs').personalNeed({soc:cupra?.value,socFresh:cupra?.quality==='measured',batteryKwh:this.config.charging.batteryKwh,targetSoc:this.config.charging.targetSoc});
    result.personalCharge=pn;
    part('chargingPlan',()=>require('./energy/charging.cjs').planSessions({priceEntity:states[this.config.entities.price],settings:{...this.config.charging,observed:require('./energy/charge-power.cjs').observedChargePower(this.history,now,{maxKw:this.config.charging.maxChargeKw}),personalStatus:pn,personal:pn.status==='ready'?pn:null,priceValidation:result.priceValidation},solar:result.patterns?.solar,now}));
    part('monthForecast',()=>{
      const {historyForecast,trackAccuracy}=require('./energy/forecast.cjs'),{dateKey}=require('./energy/time.cjs');
      const forecast=historyForecast({history:this.history,costs:result.costs,now,target:this.config.monthlyTargetEur,fixedMonthly:this.config.fixedMonthlyEur,fixedIncluded:this.config.fixedCostsIncludedInSensors===true});
      forecast.accuracy=trackAccuracy(this.store.data.memory,forecast,this.history,now,dateKey(now).slice(0,7));
      return forecast;
    });
    part('evaluation',()=>{
      const {evaluateDue}=require('./energy/evaluation.cjs');
      for(const outcome of evaluateDue(this.store.data.decisions,this.store.data.outcomes,this.history,now,this.store.data.approvals))this.store.addOutcome(outcome);
      return {outcomes:this.store.data.outcomes.length};
    });
  }
  backfill(){
    if(this.backfillInflight)return this.backfillInflight;
    if(!this.config.historyBackfillDays||this.history.data.backfilledAt||!['net','solar','charger','practice','house','price'].some(key=>this.config.entities[key]))return Promise.resolve({status:'skipped'});
    this.backfillInflight=(async()=>{
      const {backfill}=require('./energy/backfill.cjs');
      const states=await this.tools.invoke('ha.states');
      const result=await backfill({reader:{history:(...args)=>this.tools.invoke('ha.history',...args)},history:this.history,config:this.config,states,finite,now:this.clock(),days:this.config.historyBackfillDays});
      if(result.status==='done'){this.history.data.backfilledAt=new Date(this.clock()).toISOString();this.history.dirty=true;this.history.save();this.audit?.append({type:'history_backfill',agent:'energy',samples:result.samples,days:result.days});}
      return result;
    })().catch(error=>{this.logger.error('Energy Agent history:',error.message);return {status:'failed',reason:error.message};}).finally(()=>{this.backfillInflight=null;});
    return this.backfillInflight;
  }
  async checkEvents(){
    if(this.eventInflight||this.inflight)return null;
    this.eventInflight=(async()=>{
      const states=await this.tools.invoke('ha.states');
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
    if(this.scheduler)return;
    this.stopped=false;
    if(!this.config.features.analysis){this.store.data.agent.status='paused';this.store.data.agent.nextAnalysis=null;this.store.save();return;}
    this.store.data.agent.status='starting';this.store.save();
    this.audit?.append({type:'agent_started',agent:'energy'});
    this.scheduler=new Scheduler({logger:{error(){}}});
    const interval=this.config.intervalMinutes*60000;
    const job=this.scheduler.every('analysis',interval,()=>this.run('scheduled'),{retryMs:Math.min(60000,interval)});
    this.scheduler.every('events',60000,()=>this.checkEvents());
    this.run('startup').then(()=>this.backfill()).catch(()=>{job.failures=1;});
  }
  stop(){
    this.stopped=true;this.scheduler?.stop();
    if(this.scheduler)this.audit?.append({type:'agent_stopped',agent:'energy'});
    this.scheduler=null;
    try{this.history.save();}catch(error){this.logger.error('Energy Agent history:',error.message);}
    this.store.data.agent.status='stopped';this.store.data.agent.nextAnalysis=null;this.store.save();
  }
}
module.exports={finite,validateConfig,reading,analyze,JsonStore,acquireLock,HomeAssistantReader,EnergyAgent};
