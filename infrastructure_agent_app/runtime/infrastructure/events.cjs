'use strict';
// Geheugen voor storingen. Home Assistant bewaart wel getallen maar geen herkenbare storingen; dit is daarom het enige dat de agent zelf onthoudt.
const {zonedToUtc,localParts}=require('../energy/time.cjs');
const {fresh}=require('./inventory.cjs');
const MIN=60000,DAY=86400000,KEEP_DAYS=90,MAX=1000;
const localTime=s=>{const m=/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(String(s||''));return m?zonedToUtc(+m[1],+m[2],+m[3],+m[4],+m[5]):null;};
const clean=(s,n=80)=>String(s??'').replace(/[^\p{L}\p{N} .,:_/()%-]/gu,' ').replace(/\s+/g,' ').trim().slice(0,n);
function observe(memory,inventory,now){
  const {host,guests}=inventory,add=e=>{if(!memory.events.some(x=>x.key===e.key))memory.events.push(e);};
  const hostBoot=Date.parse(fresh(host.boot)||'');
  for(const g of guests){
    const seen=memory.vms[g.id]||{},boot=Date.parse(fresh(g.boot)||''),next={...seen};
    if(g.running&&Number.isFinite(boot)){
      // De integratie rekent het opstartmoment terug uit de looptijd; een paar seconden verschil is geen herstart.
      if(seen.boot&&boot-seen.boot>2*MIN)add({key:`restart:${g.id}:${Math.round(boot/MIN)}`,kind:'restart',subject:`vm-${g.id}`,label:g.label,at:boot,withHost:Number.isFinite(hostBoot)&&Math.abs(boot-hostBoot)<20*MIN});
      next.boot=boot;
    }
    if(g.running!==null){
      if(g.running!==seen.running)next.since=now;
      if(seen.running===true&&g.running===false&&g.expected==='on')add({key:`down:${g.id}:${Math.round(now/MIN)}`,kind:'down',subject:`vm-${g.id}`,label:g.label,at:now});
      next.running=g.running;
    }
    memory.vms[g.id]=next;
  }
  if(host.failedTasks.quality==='measured')for(const f of host.failures){
    const at=localTime(f?.starttime);if(at===null)continue;
    const type=clean(f.type,40).toLowerCase().replace(/[^a-z0-9_-]/g,'_')||'onbekend';add({key:`task:${type}:${at}`,kind:'task',subject:type,label:`Taak ${type}`,at,detail:clean(f.status)});
  }
  const b=host.backup,at=Date.parse(fresh(b.last)||'');
  if(Number.isFinite(at)&&fresh(b.problem)!==null)for(const id of b.guests)if(!memory.backups[id]||at>=memory.backups[id].at)memory.backups[id]={at,ok:fresh(b.problem)===false};
  memory.events=memory.events.filter(e=>now-e.at<KEEP_DAYS*DAY).sort((a,b)=>a.at-b.at).slice(-MAX);
  return memory;
}
// Terugkerend = minstens drie keer hetzelfde in veertien dagen. Herstarts samen met de server tellen als één oorzaak en niet per VM.
function recurring(events,now,{days=14,times=3}={}){
  const groups=new Map();
  for(const e of events){if(now-e.at>days*DAY||e.withHost)continue;const k=e.kind+':'+e.subject;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(e);}
  return [...groups.values()].filter(v=>v.length>=times).map(v=>{
    const hours=v.map(e=>localParts(e.at).hour),near=hours.every(h=>Math.min((h-hours[0]+24)%24,(hours[0]-h+24)%24)<=1);
    return {kind:v[0].kind,subject:v[0].subject,label:v[0].label,count:v.length,days,last:Math.max(...v.map(e=>e.at)),sameHour:near?hours[0]:null,detail:v.at(-1).detail||null};
  });
}
module.exports={observe,recurring,localTime,clean};
