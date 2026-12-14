'use strict';
// Product Agent (niveau 4): leest GitHub, schrijft uitsluitend eigen bestanden.
const fs=require('node:fs');
const path=require('node:path');
const {writeJsonAtomic,loadState,isObject}=require('../core/store.cjs');
const {ToolRegistry}=require('../core/policy.cjs');
const {AuditLog}=require('../core/audit.cjs');
const {buildReport,snapshot}=require('./report.cjs');

const BACKOFF_HOURS=[1,2,4,8,24],RETRIES=2;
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
  constructor({config,reader,clock=()=>Date.now(),logger=console,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
    this.config=config;this.sleep=sleep;this.clock=clock;this.logger=logger;this.inflight=null;
    this.dir=path.resolve(config.stateDir);this.stateFile=path.join(this.dir,'product-state.json');
    const optional=valid=>({empty:()=>null,valid:v=>v===null||valid(v)});
    // Alleen velden waarop het rapport vertrouwt, met hun type. Beschadigde delen vervallen; het origineel blijft bewaard.
    const str=v=>typeof v==='string',maybeStr=v=>v===undefined||v===null||str(v);
    const snapshotEntry=v=>isObject(v)&&str(v.sha)&&Array.isArray(v.pulls)&&v.pulls.every(Number.isInteger)&&(v.release===null||v.release===undefined||str(v.release))
      &&(v.complete===undefined||typeof v.complete==='boolean')&&(v.private===undefined||typeof v.private==='boolean');
    const pullOk=p=>isObject(p)&&Number.isInteger(p.number)&&maybeStr(p.title)&&maybeStr(p.createdAt)&&maybeStr(p.updatedAt)&&(p.draft===undefined||typeof p.draft==='boolean');
    const storedData=d=>isObject(d)&&(d.excluded===true||(isObject(d.head)&&str(d.head.sha)&&maybeStr(d.head.date)&&Array.isArray(d.pulls)&&d.pulls.every(pullOk)&&maybeStr(d.branch)
      &&(d.release===null||d.release===undefined||(isObject(d.release)&&str(d.release.tag)&&maybeStr(d.release.date)))
      &&(d.status===null||d.status===undefined||(isObject(d.status)&&str(d.status.text)&&maybeStr(d.status.file)))));
    // Planning- en privacygegevens van een repository: de scheduler vertrouwt hierop, dus semantisch valideren.
    const stamp=v=>v===null||v===undefined||(str(v)&&Number.isFinite(Date.parse(v)));
    const metaOk=v=>(v.failures===undefined||(Number.isInteger(v.failures)&&v.failures>=0&&v.failures<=1000))&&stamp(v.lastSuccess)&&stamp(v.lastFailure)&&stamp(v.nextAttempt)
      &&maybeStr(v.error)&&(v.private===undefined||typeof v.private==='boolean')
      // Een fout of eerdere mislukkingen zonder geplande nieuwe poging is inconsistent: de herhaalpoging zou verdwijnen.
      &&((!v.error&&!(v.failures>0))||typeof v.nextAttempt==='string');
    const stored=v=>isObject(v)&&metaOk(v)&&(!v.data||storedData(v.data));
    // Alleen het beschadigde veld wordt hersteld. Een onbekende privacyclassificatie geldt als privé (fail-closed).
    const mend=x=>{
      const out={...x};
      if(!(out.failures===undefined||(Number.isInteger(out.failures)&&out.failures>=0&&out.failures<=1000)))out.failures=0;
      const hadBadAttempt=!stamp(out.nextAttempt);
      for(const k of ['lastSuccess','lastFailure','nextAttempt'])if(!stamp(out[k]))out[k]=null;
      if(!maybeStr(out.error))out.error=null;
      // PRODUCT-05: een beschadigde planning mag een lopende herhaalpoging niet laten verdwijnen. Heeft de repository een fout of
      // eerdere mislukkingen, dan wordt een gecontroleerde nieuwe poging gepland volgens de normale backoff vanaf nu.
      if((hadBadAttempt||out.nextAttempt===null||out.nextAttempt===undefined)&&(out.error||out.failures>0)){
        const n=Math.max(1,Math.min(out.failures||1,BACKOFF_HOURS.length));out.failures=Math.max(out.failures||0,1);out.nextAttempt=new Date(clock()+BACKOFF_HOURS[n-1]*3600000).toISOString();
      }
      if(!(out.private===undefined||typeof out.private==='boolean'))out.private=true;
      if(out.data&&!storedData(out.data))out.data=null;
      return out;
    };
    const snapshotMap=v=>isObject(v)&&Object.values(v).every(snapshotEntry);
    const only=(v,item)=>isObject(v)?Object.fromEntries(Object.entries(v).filter(([,x])=>item(x))):{};
    this.state=loadState(this.stateFile,{clock,shape:{
      snapshot:{...optional(snapshotMap),keep:v=>only(v,snapshotEntry)},
      previous:optional(v=>isObject(v)&&snapshotMap(v.snapshot)&&(v.at===undefined||v.at===null||str(v.at))),lastReportAt:optional(v=>typeof v==='string'&&Number.isFinite(Date.parse(v))),status:{empty:()=>'idle',valid:v=>typeof v==='string'},
      // Onleesbare opgeslagen gegevens vervallen; de rest van het record blijft.
      repos:{empty:()=>({}),valid:v=>isObject(v)&&Object.values(v).every(stored),keep:v=>isObject(v)?Object.fromEntries(Object.entries(v).flatMap(([k,x])=>isObject(x)?[[k,stored(x)?x:mend(x)]]:[])):{}},
      limitedUntil:optional(v=>typeof v==='string'&&Number.isFinite(Date.parse(v)))}}).data;
    this.audit=new AuditLog(path.join(this.dir,'product-audit.jsonl'),{clock});
    this.tools=new ToolRegistry({agentId:'product',audit:this.audit});
    this.tools.register('github.repository',{effect:'read',description:'Repository lezen (GET)',run:(name,files)=>reader.repository(name,files,{includePrivate:config.includePrivate})});
    this.tools.register('report.write',{effect:'local_write',description:'Rapport lokaal opslaan',run:(file,text)=>{fs.mkdirSync(this.dir,{recursive:true});fs.writeFileSync(file+'.tmp',text,{mode:0o600});fs.renameSync(file+'.tmp',file);}});
  }
  due(){
    const now=this.clock();
    if(this.state.limitedUntil&&now<Date.parse(this.state.limitedUntil))return false;
    if(!this.state.lastReportAt||now-Date.parse(this.state.lastReportAt)>=this.config.intervalHours*3600000)return true;
    return Object.values(this.state.repos).some(r=>r.nextAttempt&&now>=Date.parse(r.nextAttempt));
  }
  run(){
    if(this.inflight)return this.inflight;
    this.inflight=this._run().finally(()=>{this.inflight=null;});
    return this.inflight;
  }
  // Voorbijgaande storingen twee keer opnieuw proberen; een limiet of toegangsfout niet.
  async #fetch(name){
    for(let attempt=0;;attempt++){
      try{return await this.tools.invoke('github.repository',name,this.config.statusFiles);}
      catch(error){
        const transient=error.transient===true||error.name==='TypeError'||error.name==='TimeoutError';
        if(!transient||attempt>=RETRIES)throw error;
        await this.sleep(2000*2**attempt);
      }
    }
  }
  async _run(){
    const now=this.clock(),stamp=new Date(now).toISOString(),entries=[];
    if(this.state.limitedUntil&&now<Date.parse(this.state.limitedUntil))throw Error('GitHub-limiet: wachten tot '+this.state.limitedUntil);
    const repos={...this.state.repos};
    let limitedUntil=null,limited=false;
    for(const name of this.config.repositories){
      const before=repos[name]||{failures:0};
      let failure=null,seen;
      if(limited)failure='overgeslagen wegens GitHub-limiet';
      else{
        try{
          const data=await this.#fetch(name);
          entries.push({name,data,private:data.private});
          if(data.limitedUntil){limited=true;limitedUntil=data.limitedUntil;}
          // Een gedeeltelijk resultaat is bruikbaar maar niet klaar: begrensd opnieuw proberen.
          const partial=data.excluded?null:data.incomplete||null,failures=partial?(before.failures||0)+1:0;
          const retryAt=partial?Math.max(now+BACKOFF_HOURS[Math.min(failures,BACKOFF_HOURS.length)-1]*3600000,data.limitedUntil||0):null;
          // Eerder bewaarde gegevens worden niet ongevraagd gewist (purge-private), maar ook niet meer gebruikt.
          repos[name]={failures,lastSuccess:stamp,lastFailure:partial?stamp:before.lastFailure||null,error:partial,nextAttempt:retryAt&&new Date(retryAt).toISOString(),private:data.private,data:data.excluded?before.data||null:data};
          continue;
        }catch(error){
          if(error.name==='PolicyError')throw error;
          failure=error.message;seen=error.private;
          if(error.limited===true){limited=true;limitedUntil=error.reset||now+3600000;}
        }
      }
      const failures=(before.failures||0)+1;
      const known=typeof seen==='boolean'?{private:seen}:{};
      const wait=BACKOFF_HOURS[Math.min(failures,BACKOFF_HOURS.length)-1]*3600000;
      repos[name]={...before,...known,failures,lastFailure:stamp,error:failure,nextAttempt:new Date(Math.max(now+wait,limitedUntil||0)).toISOString()};
      // Laatst geslaagde gegevens tonen, met hun leeftijd. Privégegevens alleen met toestemming (rapportfilter).
      entries.push({name,error:failure,private:known.private??before.private,...(before.data?{data:before.data,stale:before.lastSuccess}:{})});
    }
    const fresh=entries.filter(e=>e.data&&!e.stale);
    const waiting=limitedUntil?new Date(limitedUntil).toISOString():null;
    // Bij totale uitval blijft het vorige rapport staan.
    if(!fresh.length){
      const error=entries[0]?.error||'onbekend';
      Object.assign(this.state,{status:'error',error,repos,limitedUntil:waiting});writeJsonAtomic(this.stateFile,this.state);
      this.audit.append({type:'report_failed',agent:'product',error});
      throw Error('Geen enkele repository opgehaald: '+error);
    }
    const day=stamp.slice(0,10);
    // Een tweede run op dezelfde dag vergelijkt met hetzelfde vorige rapport, niet met zichzelf.
    const sameDay=this.state.lastReportAt?.slice(0,10)===day;
    const base=sameDay?this.state.previous:this.state.snapshot&&{snapshot:this.state.snapshot,at:this.state.lastReportAt};
    const text=buildReport({entries,previous:base?.snapshot,previousAt:base?.at,now,includePrivate:this.config.includePrivate,thresholds:this.config});
    const file=path.join(this.dir,`product-report-${day}.md`);
    this.tools.invoke('report.write',file,text);
    // Een niet-opgehaalde repository houdt haar vorige momentopname. De laatst bekende zichtbaarheid geldt overal.
    const kept={...this.state.snapshot,...snapshot(entries)},previous=base&&{...base,snapshot:{...base.snapshot}};
    for(const [name,record] of Object.entries(repos))if(record.private===true)for(const map of [kept,previous?.snapshot])if(map?.[name])map[name]={...map[name],private:true};
    const degraded=entries.some(e=>e.error||(e.data&&!e.data.excluded&&e.data.incomplete));
    this.state={schema:1,previous:previous||null,snapshot:kept,lastReportAt:stamp,status:degraded?'degraded':'ok',repos,limitedUntil:waiting};
    writeJsonAtomic(this.stateFile,this.state);
    this.audit.append({type:'report_written',agent:'product',status:this.state.status,repositories:fresh.length});
    return {file,text,status:this.state.status};
  }
  /* Migratie op verzoek: verwijder eerder opgeslagen gegevens van repositories die nu privé zijn.
     Eerder geschreven rapportbestanden blijven staan; die ruimt de eigenaar zelf op. */
  purgePrivate(){
    const names=Object.entries(this.state.repos).filter(([,r])=>r.private!==false).map(([name])=>name);
    let removed=0;
    for(const name of names){
      const had=this.state.repos[name].data||this.state.snapshot?.[name]||this.state.previous?.snapshot?.[name];
      this.state.repos[name].data=null;
      delete this.state.snapshot?.[name];delete this.state.previous?.snapshot?.[name];
      if(had)removed++;
    }
    writeJsonAtomic(this.stateFile,this.state);
    this.audit.append({type:'private_data_purged',agent:'product',repositories:removed});
    return removed;
  }
}
module.exports={ProductAgent,validateConfig};
