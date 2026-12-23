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
  return [...groups.values()].map(d=>{const outcome=evaluatePlan(d,history,now);return outcome&&{...outcome,departAt:d.departAt,approved:approved.has(d.id),...predictionFor(d,decisions,outcome.chargedKwh)};}).filter(Boolean);
}
// De voorspelling zoals die vooraf is vastgelegd. Plannen van 30 en 40 kWh uit dezelfde analyse delen venster en
// referentie; de omvang die het dichtst bij de geladen kWh ligt, is de eerlijkste voorspelling. Nooit achteraf herberekend.
function predictionFor(decision,decisions,chargedKwh){
  const known=decisions.filter(d=>d.kind==='charge_plan'&&d.departAt===decision.departAt&&d.createdAt===decision.createdAt&&Number.isFinite(d.inputKwh)&&d.inputKwh>0&&Number.isFinite(d.estimatedSavingEur));
  if(!known.length||!Number.isFinite(chargedKwh))return {};
  const p=known.reduce((a,b)=>Math.abs(b.inputKwh-chargedKwh)<Math.abs(a.inputKwh-chargedKwh)?b:a);
  return {predictedSavingEur:p.estimatedSavingEur,predictedInputKwh:p.inputKwh,predictedSolarKwh:Number.isFinite(p.solarKwh)?p.solarKwh:null};
}
const MIN_SESSIONS=5,KWH_TOLERANCE=0.25;
// Eenzijdige 95%-grens (Student, 4 vrijheidsgraden); bij meer sessies is dit aan de voorzichtige kant.
const T95=2.132;
function excludedReason(o){
  if(o.followed==='unknown')return 'te weinig metingen van de laadpaal';
  if(o.followed==='not_charged')return 'niet geladen';
  if(o.followed!=='yes')return 'plan niet of deels gevolgd';
  if(![o.estimatedDifferenceEur,o.actualCostEur,o.directCostEur].every(Number.isFinite))return 'gemeten prijzen onvolledig';
  if(!Number.isFinite(o.predictedSavingEur)||!(o.predictedInputKwh>0)||!Number.isFinite(o.predictedSolarKwh))return 'geen voorspelling vastgelegd';
  if(o.predictedSolarKwh>0.05*o.predictedInputKwh)return 'plan rekende met zonnestroom';
  if(Math.abs(o.chargedKwh-o.predictedInputKwh)>KWH_TOLERANCE*o.predictedInputKwh)return 'andere hoeveelheid geladen dan gepland';
  return null;
}
// Voorspeld verschil naast gemeten verschil, over precies dezelfde sessies. Referentie: dezelfde kWh direct laden tegen de gemeten uurprijzen.
// De referentie is berekend en niet gemeten; daarom is de sterkste uitkomst 'supported' en nooit 'bewezen'.
function compareSavings(outcomes=[]){
  const excluded={},rows=[];
  for(const o of outcomes){const reason=excludedReason(o);if(reason)excluded[reason]=(excluded[reason]||0)+1;else rows.push(o);}
  const n=rows.length,sum=key=>n?rows.reduce((s,o)=>s+o[key],0):null;
  const measuredSavingEur=sum('estimatedDifferenceEur'),predictedSavingEur=sum('predictedSavingEur');
  let status='insufficient_data';
  if(n>=MIN_SESSIONS){
    const mean=measuredSavingEur/n,sd=Math.sqrt(rows.reduce((s,o)=>s+(o.estimatedDifferenceEur-mean)**2,0)/(n-1)),margin=T95*sd/Math.sqrt(n);
    status=mean-margin>0.005?'supported':mean+margin<=0.005?'not_supported':'unclear';
  }
  const conclusion={insufficient_data:`Nog te weinig vergelijkbare sessies: ${n} van minimaal ${MIN_SESSIONS}.`,supported:'De metingen wijzen op een besparing ten opzichte van direct laden.',
    not_supported:'De metingen laten geen besparing zien ten opzichte van direct laden.',unclear:'De uitkomsten lopen te veel uiteen voor een conclusie.'}[status];
  return {status,conclusion,sessions:n,minSessions:MIN_SESSIONS,predictedSavingEur,measuredSavingEur,differenceEur:n?measuredSavingEur-predictedSavingEur:null,
    actualCostEur:sum('actualCostEur'),referenceCostEur:sum('directCostEur'),excluded,reference:'direct_charging_same_kwh_measured_prices',
    note:'Referentie: dezelfde kWh direct laden vanaf het moment van het advies, tegen de gemeten uurprijzen. Dat is berekend, niet gemeten. Zonnestroom tijdens het laden telt als netstroom.'};
}
module.exports={evaluatePlan,evaluateDue,compareSavings};
