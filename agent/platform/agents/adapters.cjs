'use strict';
// Bestaande agents (Energy, Quality, Pitmaster) op het gedeelde contract. Zij blijven zelf rekenen;
// deze adapters vertalen alleen hun uitvoer en verzinnen niets bij.
const {Blocked}=require('../runtime.cjs');
const {clean}=require('../../product/report.cjs');
const {overall}=require('../../quality/verdict.cjs');
// Invoer: GET /status van de Energy Agent.
function energy({status},{now}){
  if(!status?.health)throw new Blocked('Geen status van de Energy Agent');
  const advice=(status.advice||[]).filter(a=>a.review==='open').map(a=>({id:a.id,title:clean(a.title||a.kind,100),version:a.version,expiresAt:a.expiresAt||null}));
  return {health:status.health.state,lastSuccess:status.health.lastSuccess||null,
    stale:!status.health.lastSuccess||now-Date.parse(status.health.lastSuccess)>6*3600000,openAdvice:advice};
}
// Invoer: een run van de bestaande Quality Agent.
function quality({run,expectedSha}){
  if(!run?.sha||!Array.isArray(run.results))throw new Blocked('Geen Quality-run');
  if(run.sha!==expectedSha)throw new Blocked('Quality-run hoort bij een andere commit');
  const verdict=overall(run.results);
  return {sha:run.sha,verdict,isolated:run.environment?.isolation?.provider==='container',
    notPassed:run.results.filter(r=>r.verdict!=='passed').map(r=>({id:r.id,verdict:r.verdict,reason:clean(r.reason,120)}))};
}
// Invoer: uitkomsten van assessDish (bbq_planner_card). Leert per gerecht de afwijking tussen verwacht en werkelijk.
function pitmaster({dishes=[],outcomes=[]},{memory}){
  if(!Array.isArray(dishes)||!Array.isArray(outcomes))throw Error('dishes en outcomes zijn lijsten');
  const learned=memory.learned||={};
  for(const o of outcomes){
    if(typeof o?.id!=='string'||!Number.isFinite(o.predictedAt)||!Number.isFinite(o.readyAt))continue;
    const diff=Math.round((o.readyAt-o.predictedAt)/60000);
    if(Math.abs(diff)>240)continue;
    const list=learned[clean(o.name,60)]||=[];
    if(!list.some(x=>x.id===o.id))list.push({id:o.id,diff});
    list.splice(0,list.length-20);
  }
  const attention=dishes.filter(d=>['late','early','uncertain','no_data'].includes(d.level)).map(d=>({id:d.id,name:clean(d.name,60),level:d.level,text:clean(d.advice||d.note,160)}));
  const history=Object.fromEntries(Object.entries(learned).map(([name,list])=>{
    const sorted=list.map(x=>x.diff).sort((a,b)=>a-b),mid=sorted.length>>1;
    // Pas vanaf drie metingen; het is een geheugensteun, de verwachting zelf wordt niet aangepast.
    return [name,list.length<3?{samples:list.length,medianDiffMin:null}:{samples:list.length,medianDiffMin:sorted.length%2?sorted[mid]:Math.round((sorted[mid-1]+sorted[mid])/2)}];
  }));
  return {attention,history};
}
module.exports={energy:{id:'energy',version:'adapter-0.1',run:energy},quality:{id:'quality',version:'adapter-0.1',run:quality},pitmaster:{id:'pitmaster',version:'adapter-0.1',run:pitmaster}};
