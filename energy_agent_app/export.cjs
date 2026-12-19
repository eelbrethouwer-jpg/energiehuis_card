'use strict';
// Opt-in local snapshot. Never copy credentials, raw state or approval records.
const fs=require('node:fs'),path=require('node:path');
function snapshot(data){
 const a=data.agent||{}, l=data.latest||{}, c=l.costs||{}, p=l.powerW||{};
 const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
 const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?v:null;
 return {schema:1,agent:{status:['active','error','stopped','starting','running','paused'].includes(a.status)?a.status:'unknown',
   heartbeat:stamp(a.heartbeat),lastAnalysis:stamp(a.lastAnalysis)},
  latest:{costs:{electricityMonth:number(c.electricityMonth),targetEur:number(c.targetEur),complete:c.complete===true},
   powerW:Object.fromEntries(['net','solar','charger','practice','house','gridImport','gridExport'].map(k=>[k,number(p[k])]))},
  advice:(Array.isArray(data.decisions)?data.decisions:[]).filter(x=>!x.supersededBy&&
   ['charge_advice','charge_timing','charge_plan','budget'].includes(x.kind))
   .slice(-5).map(x=>({kind:x.kind,title:String(x.title||'').slice(0,120),reason:String(x.reason||'').slice(0,400),
    action:String(x.action||'').slice(0,240),expiresAt:stamp(x.expiresAt),estimatedSavingEur:number(x.estimatedSavingEur),
    savingBasis:x.savingBasis==='simulation'?'simulation':null})),
  activities:[]};
}
function writeSnapshot(source,dest){
 const data=JSON.parse(fs.readFileSync(source,'utf8'));
 const out=snapshot(data);
 fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
 const tmp=dest+'.tmp-'+process.pid;
 try{fs.writeFileSync(tmp,JSON.stringify(out),{mode:0o600});fs.renameSync(tmp,dest);}
 finally{try{fs.unlinkSync(tmp);}catch{}}
}
module.exports={snapshot,writeSnapshot};
