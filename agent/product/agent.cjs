'use strict';
// Product Agent (niveau 4): leest GitHub, schrijft uitsluitend eigen bestanden.
const fs=require('node:fs');
const path=require('node:path');
const {writeJsonAtomic,loadState,isObject}=require('../core/store.cjs');
const {ToolRegistry}=require('../core/policy.cjs');
const {AuditLog}=require('../core/audit.cjs');
const {buildReport,snapshot}=require('./report.cjs');

const REPO=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
function validateConfig(raw){
  const c={statusFiles:['PROJECT_STATUS.md','ROADMAP.md'],intervalHours:168,includePrivate:false,stateDir:'./output',stalePullDays:14,staleStatusDays:14,...raw};
  if(!Array.isArray(c.repositories)||!c.repositories.length||c.repositories.length>20||c.repositories.some(r=>!REPO.test(r)||r.split('/').some(part=>/^\.+$/.test(part))))throw Error('repositories must list 1..20 owner/name values');
  if(!Array.isArray(c.statusFiles)||c.statusFiles.some(f=>!/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(f)||f.split('/').includes('..')))throw Error('statusFiles must be relative paths');
  if(!Number.isFinite(c.intervalHours)||c.intervalHours<1||c.intervalHours>720)throw Error('intervalHours must be 1..720');
  for(const key of ['stalePullDays','staleStatusDays'])if(!Number.isInteger(c[key])||c[key]<1)throw Error(key+' must be a positive integer');
  return c;
}
class ProductAgent{
  constructor({config,reader,clock=()=>Date.now(),logger=console}){
    this.config=config;this.clock=clock;this.logger=logger;this.inflight=null;
    this.dir=path.resolve(config.stateDir);this.stateFile=path.join(this.dir,'product-state.json');
    const optional=valid=>({empty:()=>null,valid:v=>v===null||valid(v)});
    this.state=loadState(this.stateFile,{clock,shape:{snapshot:optional(isObject),previous:optional(isObject),lastReportAt:optional(v=>typeof v==='string'),status:{empty:()=>'idle',valid:v=>typeof v==='string'}}}).data;
    this.audit=new AuditLog(path.join(this.dir,'product-audit.jsonl'),{clock});
    this.tools=new ToolRegistry({agentId:'product',audit:this.audit});
    this.tools.register('github.repository',{effect:'read',description:'Repository lezen (GET)',run:(name,files)=>reader.repository(name,files)});
    this.tools.register('report.write',{effect:'local_write',description:'Rapport lokaal opslaan',run:(file,text)=>{fs.mkdirSync(this.dir,{recursive:true});fs.writeFileSync(file+'.tmp',text,{mode:0o600});fs.renameSync(file+'.tmp',file);}});
  }
  due(){return !this.state.lastReportAt||this.clock()-Date.parse(this.state.lastReportAt)>=this.config.intervalHours*3600000;}
  run(){
    if(this.inflight)return this.inflight;
    this.inflight=this._run().finally(()=>{this.inflight=null;});
    return this.inflight;
  }
  async _run(){
    const now=this.clock(),entries=[];
    let limited=false;
    for(const name of this.config.repositories){
      if(limited){entries.push({name,error:'overgeslagen wegens GitHub-limiet'});continue;}
      try{entries.push({name,data:await this.tools.invoke('github.repository',name,this.config.statusFiles)});}
      catch(error){if(error.name==='PolicyError')throw error;limited=error.limited===true;entries.push({name,error:error.message});}
    }
    // Bij totale uitval blijft het vorige rapport staan.
    if(!entries.some(e=>e.data)){
      this.state.status='error';this.state.error=entries[0]?.error||'onbekend';writeJsonAtomic(this.stateFile,this.state);
      this.audit.append({type:'report_failed',agent:'product',error:this.state.error});
      throw Error('Geen enkele repository opgehaald: '+this.state.error);
    }
    const day=new Date(now).toISOString().slice(0,10);
    // Een tweede run op dezelfde dag vergelijkt met hetzelfde vorige rapport, niet met zichzelf.
    const sameDay=this.state.lastReportAt?.slice(0,10)===day;
    const base=sameDay?this.state.previous:this.state.snapshot&&{snapshot:this.state.snapshot,at:this.state.lastReportAt};
    const text=buildReport({entries,previous:base?.snapshot,previousAt:base?.at,now,includePrivate:this.config.includePrivate,thresholds:this.config});
    const file=path.join(this.dir,`product-report-${day}.md`);
    this.tools.invoke('report.write',file,text);
    // Een niet-opgehaalde repository houdt haar vorige momentopname.
    this.state={schema:1,previous:base||null,snapshot:{...this.state.snapshot,...snapshot(entries)},lastReportAt:new Date(now).toISOString(),status:entries.some(e=>!e.data)?'degraded':'ok'};
    writeJsonAtomic(this.stateFile,this.state);
    this.audit.append({type:'report_written',agent:'product',status:this.state.status,repositories:entries.filter(e=>e.data).length});
    return {file,text,status:this.state.status};
  }
}
module.exports={ProductAgent,validateConfig};
