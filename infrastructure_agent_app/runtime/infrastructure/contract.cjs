'use strict';
// Statuscontract infra-status/1: het kleine overzicht dat de agent deelt met het dashboard en (na akkoord) met de cockpit.
// Gesloten contract, zoals de bestaande cockpit-telemetrie: onbekende velden worden geweigerd. Geen adressen, tokens, entiteit-ID's of opdrachtregels.
const SCHEMA='infra-status/1';
const VERDICT=['ok','attention','action','unknown'],FIT=['yes','tight','no','unknown'],SEVERITY=['critical','warning','tip'],RUN=['running','stopped','unknown'],QUALITY=['measured','stale','unknown'],BASIS=['measured','predicted'];
const LINE={ok:'Alles in orde',attention:'Aandacht nodig',action:'Actie nodig',unknown:'Onbekend: geen verse gegevens'};
const cut=(s,n)=>{const t=String(s??'').replace(/\s+/g,' ').trim();return t.length>n?t.slice(0,n-1)+'…':t;};
const short=(f)=>({verdict:f.verdict,reason:cut(f.reason,260)});
function toStatus(r){
  const fact=id=>r.facts.find(f=>f.id===id),val=id=>{const f=fact(id);return f&&f.quality==='measured'&&typeof f.value==='number'?Math.round(f.value*10)/10:null;},q=id=>fact(id)?.quality||'unknown';
  const first=r.advice.find(a=>a.severity!=='tip');
  const top=r.facts.filter(f=>f.id.startsWith('storage.')&&f.quality==='measured').sort((a,b)=>b.value-a.value)[0],e=r.energy;
  return {schema:SCHEMA,as_of:r.asOf,verdict:r.verdict,line:cut(first?`${LINE[r.verdict]}: ${first.title}`:LINE[r.verdict],200),
    facts:{quality:q('host.memory'),cpu_percent:val('host.cpu'),memory_percent:val('host.memory'),memory_free_mib:r.capacity.freeMib,allocated_percent:r.capacity.allocatedPercent,storage_percent:top?Math.round(top.value*10)/10:null,failed_tasks_24h:val('host.tasks'),last_backup_at:r.lastBackupAt,last_backup_ok:r.lastBackupOk},
    vms:r.guests.map(g=>({id:`vm-${g.id}`,status:g.running===true?'running':g.running===false?'stopped':'unknown',expected:g.expected})).slice(0,20),
    capacity:{now:{cloud_build:short(r.capacity.now.cloudBuild),review:short(r.capacity.now.review),extra_vm:short(r.capacity.now.extraVm)},
      evening:{at:r.capacity.evening.at,basis:r.capacity.evening.basis,cloud_build:short(r.capacity.evening.cloudBuild),review:short(r.capacity.evening.review),note:cut(r.capacity.evening.note,160)},advisory_only:true},
    predictions:r.predictions.filter(p=>p.available).slice(0,8).map(p=>({id:p.id,text:cut(`${p.label}: ${p.text}`,220),based_on:cut(p.basedOn,60)})),
    advice:r.advice.slice(0,8).map(a=>({id:a.id,severity:a.severity,title:cut(a.title,140),why:cut(a.why.join(' '),300),effect:cut(a.proposal.effect,160),since:a.since})),
    energy:{measured:{available:e.measured.available,now_w:e.measured.nowW??null,today_kwh:e.measured.today?.kwh??null,month_kwh:e.measured.month?.kwh??null,month_eur:e.measured.month?.eur??null,month_hours_percent:e.measured.month?Math.round(e.measured.month.coverage*100):null},
      estimated:{available:e.estimated.available,now_w:e.estimated.nowW??null,today_kwh:e.estimated.today?.kwh??null,month_kwh:e.estimated.month?.kwh??null,month_eur:e.estimated.month?.eur??null,month_hours_percent:e.estimated.month?Math.round(e.estimated.month.coverage*100):null}}};
}
const isNum=v=>v===null||(typeof v==='number'&&Number.isFinite(v)),isText=n=>v=>typeof v==='string'&&v.length<=n,isTime=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(v)&&Number.isFinite(Date.parse(v)),maybe=f=>v=>v===null||f(v),oneOf=l=>v=>l.includes(v),bool=v=>typeof v==='boolean',id=v=>typeof v==='string'&&/^[a-z0-9_.-]{1,90}$/.test(v);
const obj=shape=>(v,p='')=>{if(v===null||typeof v!=='object'||Array.isArray(v))return [p||'document'];const extra=Object.keys(v).filter(k=>!Object.hasOwn(shape,k)).map(k=>`${p}.${k} onbekend`);
  return extra.concat(...Object.entries(shape).map(([k,f])=>{if(!Object.hasOwn(v,k))return [`${p}.${k} ontbreekt`];const r=f(v[k],`${p}.${k}`);return Array.isArray(r)?r:r?[]:[`${p}.${k} ongeldig`];}));};
const listOf=(f,max)=>(v,p)=>!Array.isArray(v)||v.length>max?[p+' ongeldig']:v.flatMap((x,i)=>f(x,`${p}[${i}]`));
const fits=obj({verdict:oneOf(FIT),reason:isText(260)}),meter=obj({available:bool,now_w:isNum,today_kwh:isNum,month_kwh:isNum,month_eur:isNum,month_hours_percent:isNum});
const check=obj({schema:v=>v===SCHEMA,as_of:isTime,verdict:oneOf(VERDICT),line:isText(200),
  facts:obj({quality:oneOf(QUALITY),cpu_percent:isNum,memory_percent:isNum,memory_free_mib:isNum,allocated_percent:isNum,storage_percent:isNum,failed_tasks_24h:isNum,last_backup_at:maybe(isTime),last_backup_ok:maybe(bool)}),
  vms:listOf(obj({id:v=>/^vm-\d{1,6}$/.test(v),status:oneOf(RUN),expected:oneOf(['on','off','any'])}),20),
  capacity:obj({now:obj({cloud_build:fits,review:fits,extra_vm:fits}),evening:obj({at:isTime,basis:oneOf(BASIS),cloud_build:fits,review:fits,note:isText(160)}),advisory_only:v=>v===true}),
  predictions:listOf(obj({id,text:isText(220),based_on:isText(60)}),8),
  advice:listOf(obj({id,severity:oneOf(SEVERITY),title:isText(140),why:isText(300),effect:isText(160),since:isTime}),8),
  energy:obj({measured:meter,estimated:meter})});
// Geeft een lijst met fouten; leeg = geldig.
const validateStatus=doc=>check(doc);
module.exports={toStatus,validateStatus,SCHEMA,LINE};
