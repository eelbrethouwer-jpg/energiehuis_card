'use strict';
// Achteraf: is het laadadvies gevolgd en wat kostte het ongeveer? Schatting op uurmetingen, geen bewezen besparing.
const {HOUR}=require('./history.cjs');

function evaluatePlan(decision,history,now){
  const from=Date.parse(decision.createdAt),to=Date.parse(decision.departAt);
  if(!(to<=now))return null;
  const firstHour=Math.ceil(from/HOUR)*HOUR,lastHour=Math.floor(to/HOUR)*HOUR;
  const expected=Math.max(0,Math.round((lastHour-firstHour)/HOUR));
  const charger=history.hourly('charger',firstHour,lastHour,{minQuarters:2});
  const base={id:decision.id,evaluatedAt:new Date(now).toISOString(),kind:'charge_outcome'};
  if(!expected||charger.length<0.8*expected)return {...base,followed:'unknown',reason:'Te weinig metingen van de laadpaal in het venster.'};
  const kwh=charger.reduce((s,r)=>s+Math.max(0,r.value)/1000,0);
  if(kwh<1)return {...base,followed:'not_charged',chargedKwh:kwh};
  const inAdvice=t=>decision.blocks.some(b=>t<Date.parse(b.end)&&t+HOUR>Date.parse(b.start));
  const share=charger.filter(r=>inAdvice(r.t)).reduce((s,r)=>s+Math.max(0,r.value)/1000,0)/kwh;
  const outcome={...base,followed:share>=0.8?'yes':share>=0.4?'partly':'no',chargedKwh:kwh,shareInAdvice:share};
  const prices=new Map(history.hourly('price',firstHour,lastHour).map(r=>[r.t,r.value]));
  if(charger.every(r=>r.value<=100||prices.has(r.t))){
    const actual=charger.reduce((s,r)=>s+Math.max(0,r.value)/1000*(prices.get(r.t)??0),0);
    // Vergelijking: dezelfde kWh direct vanaf het begin van het venster, met hetzelfde piekvermogen.
    const peak=Math.max(...charger.map(r=>r.value))/1000;
    let left=kwh,direct=0,complete=true;
    for(let t=firstHour;t<lastHour&&left>1e-6;t+=HOUR){const use=Math.min(left,peak);if(!prices.has(t)){complete=false;break;}direct+=use*prices.get(t);left-=use;}
    outcome.actualCostEur=actual;
    if(complete&&left<=1e-6){outcome.directCostEur=direct;outcome.estimatedDifferenceEur=direct-actual;outcome.method='hourly_power_x_hourly_price';}
  }
  return outcome;
}
// Eén uitkomst per vertrekmoment, anders telt dezelfde laadsessie dubbel.
// Beoordeeld wordt het goedgekeurde plan, anders het eerste voorstel met de grootste sessie.
function evaluateDue(decisions,outcomes,history,now,approvals=[]){
  const done=new Set(outcomes.map(o=>o.departAt));
  const approved=new Set(approvals.filter(a=>a.choice==='approved').map(a=>a.id));
  const rank=x=>[approved.has(x.id)?1:0,-Date.parse(x.createdAt),x.kwh];
  const better=(a,b)=>{const x=rank(a),y=rank(b);for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]>y[i];return false;};
  const groups=new Map();
  for(const d of decisions){
    if(d.kind!=='charge_plan'||done.has(d.departAt))continue;
    const best=groups.get(d.departAt);
    if(!best||better(d,best))groups.set(d.departAt,d);
  }
  return [...groups.values()].map(d=>{const outcome=evaluatePlan(d,history,now);return outcome&&{...outcome,departAt:d.departAt,approved:approved.has(d.id)};}).filter(Boolean);
}
module.exports={evaluatePlan,evaluateDue};
