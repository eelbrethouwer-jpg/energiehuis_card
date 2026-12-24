'use strict';
// Bestaande agents (Energy, Quality, Pitmaster) op het gedeelde contract. Zij blijven zelf rekenen;
// deze adapters vertalen alleen hun uitvoer en verzinnen niets bij.
const {Blocked}=require('../runtime.cjs');
const {clean}=require('../../product/report.cjs');
const {overall}=require('../../quality/verdict.cjs');
// Namen komen van buiten en worden als sleutel gebruikt: gereserveerde woorden krijgen een voorvoegsel.
const key=value=>{const name=clean(value,60);return name in {}?'naam '+name:name;};
// Invoer: GET /status van de Energy Agent.
function energy({status},{now,memory}){
  if(!status?.health)throw new Blocked('Geen status van de Energy Agent');
  const advice=(status.advice||[]).filter(a=>a.review==='open').map(a=>({id:a.id,title:clean(a.title||a.kind,100),version:a.version,expiresAt:a.expiresAt||null}));
  const stale=!status.health.lastSuccess||now-Date.parse(status.health.lastSuccess)>6*3600000;
  memory.staleStreak=stale?(memory.staleStreak||0)+1:0;
  // Uitkomsten die de Energy Agent zelf al heeft vastgesteld; hier niets opnieuw berekend.
  return {health:status.health.state,lastSuccess:status.health.lastSuccess||null,stale,staleStreak:memory.staleStreak,openAdvice:advice,savings:status.savings??null};
}
// Invoer: een run van de bestaande Quality Agent.
function quality({run,expectedSha},{memory}){
  if(!run?.sha||!Array.isArray(run.results))throw new Blocked('Geen Quality-run');
  if(run.sha!==expectedSha)throw new Blocked('Quality-run hoort bij een andere commit');
  const verdict=overall(run.results),repo=key(run.name||'onbekend'),seen=(memory.failures||={})[repo]||={};
  // Per onderdeel onthouden bij welke commits het niet slaagde.
  for(const r of run.results)if(r.verdict!=='passed'){const id=key(r.id),list=seen[id]||=[];if(!list.includes(run.sha))list.push(run.sha);list.splice(0,list.length-20);}
  return {sha:run.sha,verdict,isolated:run.environment?.isolation?.provider==='container',
    notPassed:run.results.filter(r=>r.verdict!=='passed').map(r=>({id:r.id,verdict:r.verdict,reason:clean(r.reason,120),commitsAffected:seen[key(r.id)].length}))};
}
// Invoer: uitkomsten van assessDish en de historie van de Pitmaster Agent (feeds.pitmasterOutcomes).
function pitmaster({dishes=[],outcomes=[]},{memory}){
  if(!Array.isArray(dishes)||!Array.isArray(outcomes))throw Error('dishes en outcomes zijn lijsten');
  const learned=memory.learned||={};
  for(const o of outcomes){
    if(typeof o?.id!=='string'||!Number.isFinite(o.diffMin)||Math.abs(o.diffMin)>240)continue;
    const name=key(o.name),list=learned[name]||=[];
    if(!list.some(x=>x.id===o.id))list.push({id:o.id,diff:Math.round(o.diffMin)});
    list.splice(0,list.length-20);
  }
  const history=Object.fromEntries(Object.entries(learned).map(([name,list])=>{
    const sorted=list.map(x=>x.diff).sort((a,b)=>a-b),mid=sorted.length>>1;
    // Pas vanaf drie metingen.
    const median=list.length<3?null:sorted.length%2?sorted[mid]:Math.round((sorted[mid-1]+sorted[mid])/2);
    // Speling voor de planning, vanaf vijf metingen: bij vier van de vijf keer viel het niet later uit. Vuistregel, geen garantie.
    const buffer=list.length<5?null:Math.max(0,sorted[Math.ceil(sorted.length*0.8)-1]);
    return [name,{samples:list.length,medianDiffMin:median,bufferMin:buffer}];
  }));
  // Het geleerde wordt een geheugensteun; de verwachte tijd zelf blijft die van de Pitmaster Agent.
  const remark=d=>{
    const h=Object.hasOwn(history,key(d.name))?history[key(d.name)]:null;
    if(!h||h.medianDiffMin===null||Math.abs(h.medianDiffMin)<10)return '';
    return `Bij eerdere keren (${h.samples}×) was dit gerecht ${Math.abs(h.medianDiffMin)} min ${h.medianDiffMin>0?'later':'eerder'} dan eerst geschat.`;
  };
  const attention=dishes.filter(d=>['late','early','uncertain','no_data'].includes(d.level)||remark(d))
    .map(d=>({id:d.id,name:clean(d.name,60),level:d.level,text:[clean(d.advice||d.note,160),remark(d)].filter(Boolean).join(' ')}));
  const planning=Object.entries(history).filter(([,h])=>h.bufferMin>=10).map(([name,h])=>({name,bufferMin:h.bufferMin,
    text:`Plan voor ${name} ongeveer ${Math.ceil(h.bufferMin/5)*5} min speling (uit ${h.samples} eerdere keren).`}));
  return {attention,history,planning};
}
module.exports={energy:{id:'energy',version:'adapter-0.1',run:energy},quality:{id:'quality',version:'adapter-0.1',run:quality},pitmaster:{id:'pitmaster',version:'adapter-0.1',run:pitmaster}};
