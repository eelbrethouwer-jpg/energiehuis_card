'use strict';
// Infrastructure Agent, autonomieniveau 3: zelfstandig lezen, analyseren en voorstellen voorbereiden. Er bestaat in deze code geen weg naar Proxmox en geen Home Assistant-servicecall.
const path=require('node:path');
const {loadState,writeJsonAtomic,list,map}=require('../core/store.cjs');
const {nextLocalTime}=require('../energy/time.cjs');
const {observeMeters,provenRows,isMeter}=require('./meters.cjs');
const {readInventory,measure,fresh}=require('./inventory.cjs');
const {observe}=require('./events.cjs');
const {analyse}=require('./analysis.cjs');
const {energyReport}=require('./energy.cjs');
const {toStatus,validateStatus}=require('./contract.cjs');
const VERSION='0.1.0-beta.1',HOUR=3600000,DAY=24*HOUR;
const DEFAULT_VMS={100:{label:'Home Assistant',expected:'on'},101:{label:'AI Development',expected:'on'},102:{label:'Agent Runtime',expected:'on'},103:{label:'App Hosting',expected:'on'},104:{label:'Planner Recovery',expected:'off'},105:{label:'AI Acceptance',expected:'any'}};
const ENTITY=/^sensor\.[a-z0-9_]+$/,isObj=v=>v&&typeof v==='object'&&!Array.isArray(v);
function validateConfig(raw){
  const c=isObj(raw)?raw:{},fail=m=>{throw Error('Instelling ongeldig: '+m);};
  const number=(k,d,min,max)=>{const v=c[k]??d;if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail(`${k} moet tussen ${min} en ${max} liggen`);return v;};
  const url=c.homeAssistantUrl||'http://homeassistant:8123';let u;try{u=new URL(url);}catch{fail('homeAssistantUrl');}if(!['http:','https:'].includes(u.protocol)||u.username||u.password)fail('homeAssistantUrl');
  for(const k of ['prefix','node'])if(c[k]!==undefined&&!/^[a-z0-9_]{1,40}$/.test(c[k]))fail(`${k}: alleen kleine letters, cijfers en _`);
  const vms={};for(const [id,v] of Object.entries(c.vms||DEFAULT_VMS)){if(!/^\d{1,6}$/.test(id)||!isObj(v)||!['on','off','any'].includes(v.expected??'any'))fail(`vms.${id}: verwacht {"label":"…","expected":"on|off|any"}`);vms[id]={label:`VM ${id}${v.label?' '+String(v.label).slice(0,40):''}`,expected:v.expected??'any'};}
  const entities={};for(const k of ['power','energy','price']){const v=c.entities?.[k];if(v){if(!ENTITY.test(v))fail(`entities.${k} moet een sensor zijn`);entities[k]=v;}}
  const start=c.eveningStart??'23:40';nextLocalTime(0,start);
  if(c.ignoredAdvice!==undefined&&!(Array.isArray(c.ignoredAdvice)&&c.ignoredAdvice.every(x=>typeof x==='string')))fail('ignoredAdvice');
  return {homeAssistantUrl:url.replace(/\/$/,''),prefix:c.prefix||'pve',node:c.node||'pve',vms,entities,eveningStart:start,eveningHours:number('eveningHours',3,1,12),backupMaxAgeHours:number('backupMaxAgeHours',48,1,2400),
    reviewVm:number('reviewVm',101,1,999999),starterVm:number('starterVm',103,1,999999),reviewMemoryMib:number('reviewMemoryMib',2048,128,65536),extraVmMib:number('extraVmMib',2048,128,65536),reviewCpuPercent:number('reviewCpuPercent',50,1,100),
    aiVms:(Array.isArray(c.aiVms)?c.aiVms:[101,102,103,104,105]).map(Number).filter(Number.isInteger),idleW:c.idleW?number('idleW',null,1,2000):null,maxW:c.maxW?number('maxW',null,1,3000):null,ignoredAdvice:c.ignoredAdvice||[],
    stateFile:c.stateFile||'infrastructure-state.json',statusFile:c.statusFile||null,statusPort:number('statusPort',8770,0,65535),statusHost:c.statusHost||'127.0.0.1',statusAllowedPeer:c.statusAllowedPeer||null,intervalMinutes:number('intervalMinutes',5,1,60)};
}
const toMs=t=>typeof t==='number'?t:Date.parse(t);
class InfrastructureAgent{
  constructor({config,reader,openStats,clock=()=>Date.now(),logger=console}){
    this.config=config;this.reader=reader;this.openStats=openStats;this.clock=clock;this.logger=logger;this.series={};this.statsAt=0;this.statsError=null;this.latest=null;this.lastError=null;
    this.file=path.resolve(config.stateFile);
    const loaded=loadState(this.file,{schema:1,label:'infrastructure',clock,shape:{events:list(e=>isObj(e)&&typeof e.key==='string'&&Number.isFinite(e.at)),vms:map(),backups:map(b=>isObj(b)&&Number.isFinite(b.at)),advice:map(a=>isObj(a)&&Number.isFinite(a.since)),meters:map(isMeter)}});
    this.memory=loaded.data;if(loaded.recovered)logger.error('Infrastructure Agent: geheugen hersteld ('+loaded.recovered+'); het origineel is bewaard.');
  }
  // Uurstatistieken van 35 dagen, hooguit één keer per uur. Alleen de sensoren die de analyse nodig heeft.
  async loadStats(inventory,now){
    if(now-this.statsAt<HOUR-60000)return;
    const {host,guests,storages}=inventory,e=this.config.entities,ids=[...new Set([host.cpu,host.memory,...storages.map(s=>s.used),...guests.flatMap(g=>[g.cpu,g.memory])].map(m=>m.entity).concat(e.power,e.price).filter(Boolean))];
    let sock=null;
    try{
      sock=await this.openStats();const base={start_time:new Date(now-35*DAY).toISOString(),end_time:new Date(now).toISOString(),period:'hour'},series={};
      const put=r=>{for(const [id,rows] of Object.entries(r||{}))series[id]=(Array.isArray(rows)?rows:[]).map(x=>({t:toMs(x.start),mean:x.mean??null,max:x.max??null,change:x.change??null})).filter(x=>Number.isFinite(x.t));};
      if(ids.length)put(await sock.request('recorder/statistics_during_period',{...base,statistic_ids:ids,types:['mean','max']}));
      if(e.energy)put(await sock.request('recorder/statistics_during_period',{...base,statistic_ids:[e.energy],types:['change'],units:{energy:'kWh'}}));
      this.series=series;this.statsAt=now;this.statsError=null;
    }catch(error){this.statsError=String(error.message||error);this.logger.error('Infrastructure Agent historie:',this.statsError);}
    finally{try{sock?.close();}catch{}}
  }
  async refresh(){
    const now=this.clock(),c=this.config;
    try{
      const states=await this.reader.states(),inventory=readInventory(states,{prefix:c.prefix,node:c.node,vms:c.vms,now});
      await this.loadStats(inventory,now);
      observe(this.memory,inventory,now);
      const config={...c,evening:{start:c.eveningStart,startMs:nextLocalTime(now,c.eveningStart),hours:c.eveningHours}};
      const result=analyse({inventory,series:this.series,memory:this.memory,config,now});
      const seen={};for(const a of result.advice){a.since=new Date(this.memory.advice[a.id]?.since??now).toISOString();seen[a.id]={since:Date.parse(a.since)};}
      this.memory.advice=seen;
      // Een meter die niet meer meldt telt niet als actueel, en van zijn historie tellen alleen aantoonbaar gemeten uren (zie meters.cjs).
      const live=(id,maxAge)=>measure(states,id,now,maxAge),power=live(c.entities.power,10*60000),price=live(c.entities.price,2*HOUR),counter=live(c.entities.energy,2*HOUR);
      this.memory.meters=observeMeters(this.memory.meters,Object.fromEntries([[c.entities.power,power],[c.entities.price,price],[c.entities.energy,counter]].filter(([id])=>id)),now);
      const until=(id,m)=>id?provenRows(this.series[id],this.memory.meters[id],m):[];
      const kw=power.attributes.unit_of_measurement==='kW'?1000:1,watts=fresh(power),powerRows=until(c.entities.power,power).map(r=>({...r,mean:r.mean===null?null:r.mean*kw}));
      const energy=energyReport({now,power:watts===null?null:watts*kw,rows:{power:powerRows,energy:until(c.entities.energy,counter),price:until(c.entities.price,price),cpu:this.series[inventory.host.cpu.entity]},
        model:{idleW:c.idleW,maxW:c.maxW,reviewCpuPercent:c.reviewCpuPercent},hostCpuNow:fresh(inventory.host.cpu),aiGuests:c.aiVms,guests:inventory.guests,hostMemoryMib:inventory.host.memoryTotalMib,priceNow:fresh(price),meterSet:!!(c.entities.power||c.entities.energy)});
      energy.measured.meter={quality:c.entities.power?power.quality:'unknown',at:power.at};
      const b=inventory.host.backup;
      this.latest={schema:'infrastructure-agent/1',version:VERSION,readOnly:true,autonomy:'Niveau 3: analyseren en voorbereiden. Uitvoeren alleen na akkoord, met de hand.',asOf:new Date(now).toISOString(),...result,energy,
        guests:inventory.guests.map(g=>({id:g.id,label:g.label,expected:g.expected,running:g.running,cpu:fresh(g.cpu),memory:fresh(g.memory),memoryTotalMib:g.memoryTotalMib===null?null:Math.round(g.memoryTotalMib),disk:fresh(g.disk),boot:fresh(g.boot),agent:fresh(g.agent)})),
        lastBackupAt:fresh(b.last)&&new Date(fresh(b.last)).toISOString(),lastBackupOk:fresh(b.problem)===null?null:!fresh(b.problem),history:{hours:Math.max(0,...Object.values(this.series).map(r=>r.length)),error:this.statsError},version_proxmox:fresh(inventory.host.version)};
      writeJsonAtomic(this.file,this.memory);
      this.publish();this.lastError=null;return this.latest;
    }catch(error){this.lastError={at:new Date(now).toISOString(),message:String(error.message||error)};throw error;}
  }
  status(){return toStatus(this.latest);}
  // Eén klein bestand voor het dashboard. Voldoet het niet aan het eigen contract, dan wordt er niets gepubliceerd.
  publish(){
    if(!this.config.statusFile)return;
    const doc=this.status(),errors=validateStatus(doc);if(errors.length)throw Error('Statusdocument ongeldig: '+errors.slice(0,3).join(', '));
    writeJsonAtomic(this.config.statusFile,doc);
  }
  view(){return {latest:this.latest,error:this.lastError};}
}
module.exports={InfrastructureAgent,validateConfig,VERSION,DEFAULT_VMS};
