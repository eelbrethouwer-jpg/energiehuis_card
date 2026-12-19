'use strict';
// Opt-in local snapshot. Only explicit, bounded fields leave the app.
const fs=require('node:fs'),path=require('node:path');
const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?v:null;
function forecastView(f,c){
 if(!f||!Number.isFinite(f.monthlyForecast))return null;
 const range=Array.isArray(f.rangeEur)&&f.rangeEur.length===2&&f.rangeEur.every(Number.isFinite)?f.rangeEur:null;
 const gasKnown=number(c.gasMonth)!==null,fixedKnown=c.fixedKnown===true||c.fixedIncluded===true;
 const complete=f.quality==='indicative'&&gasKnown&&fixedKnown;
 return {monthlyForecast:number(f.monthlyForecast),rangeEur:range,targetEur:number(f.targetEur),
  quality:complete?'indicative':'partial',missing:[...(!gasKnown?['gas']:f.quality==='lower_bound'?['gas_history']:[]),...(!fixedKnown?['fixed']:[])],
  status:complete&&['on_track','at_risk','over_target'].includes(f.status)?f.status:'unknown',
  daysAvailable:number(f.daysAvailable)};
}
function planView(p){
 if(!p||!['ready','disabled','not_configured','no_prices','uncertain_prices','failed'].includes(p.status))return null;
 const sessions=p.status==='ready'&&Array.isArray(p.sessions)?p.sessions.slice(0,4).map(s=>({
  kwh:number(s.kwh),feasible:s.feasible===true,costEur:number(s.costEur),directCostEur:number(s.directCostEur),
  savingEur:number(s.savingEur),solarKwh:number(s.solarKwh),shortfallKwh:number(s.shortfallKwh),
  blocks:Array.isArray(s.blocks)?s.blocks.slice(0,48).filter(b=>stamp(b.start)&&stamp(b.end)&&Date.parse(b.end)>Date.parse(b.start))
   .map(b=>({start:stamp(b.start),end:stamp(b.end),kwh:number(b.kwh)})):[]
 } )):[];
 return {status:p.status,departAt:stamp(p.departAt),pricesKnownUntil:stamp(p.pricesKnownUntil),
  completeHorizon:p.completeHorizon===true,sessions};
}
function snapshot(data){
 const a=data.agent||{},l=data.latest||{},c=l.costs||{},p=l.powerW||{},s=l.savings||{};
 const plan=number(p.charger)!==null&&p.charger>1000?{status:'charging',sessions:[]}:planView(l.chargingPlan);
 const opportunities=(plan?.sessions||[]).filter(x=>x.feasible&&Number.isFinite(x.savingEur));
 // Alternative 30/40 kWh scenarios must never be added together.
 const latestOpportunity=opportunities.length?Math.max(...opportunities.map(x=>x.savingEur)):null;
 return {schema:1,agent:{status:['active','error','stopped','starting','running','paused'].includes(a.status)?a.status:'unknown',
  heartbeat:stamp(a.heartbeat),lastAnalysis:stamp(a.lastAnalysis)},
  latest:{costs:{electricityMonth:number(c.electricityMonth),gasMonth:number(c.gasMonth),
   fixedMonth:number(c.fixedMonth),fixedIncluded:c.fixedIncluded===true,fixedKnown:c.fixedKnown===true||c.fixedIncluded===true,
   knownMonthly:number(c.knownMonthly),targetEur:number(c.targetEur),complete:c.complete===true},
   forecast:forecastView(l.monthForecast,c),chargingPlan:plan,
   powerW:Object.fromEntries(['net','solar','charger','practice','house','gridImport','gridExport'].map(k=>[k,number(p[k])]))},
  savings:{latestSimulatedOpportunityEur:latestOpportunity,
   estimatedRealisedEur:number(s.estimatedRealisedEur),estimatedCount:number(s.estimatedCount),
   verifiedSavingEur:null},
  advice:(Array.isArray(data.decisions)?data.decisions:[]).filter(x=>!x.supersededBy&&
   ['charge_advice','charge_timing','charge_plan','budget'].includes(x.kind))
   .slice(-5).map(x=>({kind:x.kind,title:String(x.title||'').slice(0,120),reason:String(x.reason||'').slice(0,400),
    action:String(x.action||'').slice(0,240),expiresAt:stamp(x.expiresAt),estimatedSavingEur:number(x.estimatedSavingEur),
    savingBasis:x.savingBasis==='simulation'?'simulation':null})),
  activities:[]};
}
function writeSnapshot(source,dest){
 const data=JSON.parse(fs.readFileSync(source,'utf8')),out=snapshot(data);
 fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
 const tmp=dest+'.tmp-'+process.pid;
 try{fs.writeFileSync(tmp,JSON.stringify(out),{mode:0o600});fs.renameSync(tmp,dest);}
 finally{try{fs.unlinkSync(tmp);}catch{}}
}
module.exports={snapshot,writeSnapshot};
