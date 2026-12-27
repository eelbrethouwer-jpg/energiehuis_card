'use strict';
// Achteraf: is het laadadvies gevolgd en wat kostte het ongeveer? Schatting op kwartiermetingen, geen bewezen besparing.
const {HOUR,QUARTER}=require('./history.cjs');
const METHOD='quarter_power_x_quarter_price',IDLE_W=100;

// Kwartieren van het venster met hun werkelijke duur; het eerste en laatste kwartier kunnen gedeeltelijk zijn.
function segments(history,from,to){
  // Een doorgetrokken oude waarde (recorder_held) is niet in dat kwartier gemeten en telt dus als ontbrekend.
  const real=c=>c&&c.origin!=='recorder_held'?c:undefined;
  const power=history.quarters('charger',from,to),price=history.quarters('price',from,to),out=[];
  for(let q=Math.floor(from/QUARTER)*QUARTER;q<to;q+=QUARTER){
    const start=Math.max(q,from),end=Math.min(q+QUARTER,to),w=real(power.get(q))?.value,p=real(price.get(q));
    // Een uurgemiddelde uit de statistieken is geen kwartierprijs. Onaannemelijke prijzen (andere eenheid) zijn onbekend.
    const known=p&&p.origin!=='statistiek'&&Math.abs(p.value)<5;
    out.push({start,end,hours:(end-start)/HOUR,measured:w!==undefined,kw:w>IDLE_W?w/1000:0,price:known?p.value:null});
  }
  return out;
}
// Werkelijke tijd (in uren) dat een segment binnen de laadblokken valt; overlappende blokken tellen niet dubbel.
function advisedHours(segment,blocks){
  let ms=0,reached=segment.start;
  for(const b of blocks){
    const start=Math.max(b.start,reached),end=Math.min(b.end,segment.end);
    if(end>start){ms+=end-start;reached=end;}
  }
  return ms/HOUR;
}
function evaluatePlan(decision,history,now){
  const from=Date.parse(decision.createdAt),to=Date.parse(decision.departAt);
  if(!(to<=now))return null;
  const all=to>from?segments(history,from,to):[],measured=all.filter(s=>s.measured),complete=all.length>0&&measured.length===all.length;
  const base={id:decision.id,evaluatedAt:new Date(now).toISOString(),kind:'charge_outcome',dataComplete:complete};
  const unknown={...base,followed:'unknown',reason:'Te weinig metingen van de laadpaal in het venster.'};
  if(!all.length||measured.length<0.8*all.length)return unknown;
  const energy=list=>list.reduce((sum,s)=>sum+s.kw*s.hours,0),kwh=energy(measured);
  // Een ontbrekend kwartier kan een laadsessie verbergen: dan is 'niet geladen' niet vast te stellen.
  if(kwh<1)return complete?{...base,followed:'not_charged',chargedKwh:kwh}:unknown;
  const blocks=decision.blocks.map(b=>({start:Date.parse(b.start),end:Date.parse(b.end)})).sort((a,b)=>a.start-b.start);
  const share=measured.reduce((sum,s)=>sum+s.kw*advisedHours(s,blocks),0)/kwh,atLeast=limit=>share>=limit-1e-9;
  const outcome={...base,followed:atLeast(0.8)?'yes':atLeast(0.4)?'partly':'no',chargedKwh:kwh,shareInAdvice:share};
  // Bedragen alleen als elk kwartier van het venster is gemeten én een eigen prijs heeft.
  const charging=all.filter(s=>s.kw>0);
  if(!complete||all.some(s=>s.price===null))return outcome;
  outcome.actualCostEur=charging.reduce((sum,s)=>sum+s.kw*s.hours*s.price,0);
  // Referentie: dezelfde kWh direct vanaf het advies, kwartier voor kwartier geprijsd. Het referentievermogen is het hoogste
  // gemeten kwartiervermogen in dit venster, constant gehouden: niet het ingestelde maximum en geen gemeten direct laden.
  const peak=Math.max(...charging.map(s=>s.kw));
  let left=kwh,direct=0;
  for(const s of all){
    if(left<=1e-9)break;
    const use=Math.min(left,peak*s.hours);direct+=use*s.price;left-=use;
  }
  return {...outcome,referencePowerKw:peak,directCostEur:direct,estimatedDifferenceEur:direct-outcome.actualCostEur,method:METHOD};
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
  return [...groups.values()].map(d=>{
    const first=evaluatePlan(d,history,now);
    if(!first)return null;
    // Eén plan voor alles: opvolging, laadblokken en voorspelling. Wat de eigenaar goedkeurde gaat voor.
    const plan=approved.has(d.id)?d:closestPlan(d,decisions,first.chargedKwh);
    const outcome=plan===d?first:evaluatePlan(plan,history,now);
    return {...outcome,departAt:plan.departAt,approved:approved.has(plan.id),...predictionOf(plan)};
  }).filter(Boolean);
}
// Plannen van 30 en 40 kWh uit dezelfde analyse delen venster en referentie. Gekozen wordt op omvang, nooit op kosten of opvolging.
function closestPlan(decision,decisions,chargedKwh){
  if(!Number.isFinite(chargedKwh)||!(decision.inputKwh>0))return decision;
  const distance=d=>Math.abs(d.inputKwh-chargedKwh);
  return decisions.filter(d=>d.kind==='charge_plan'&&d.departAt===decision.departAt&&d.createdAt===decision.createdAt&&d.inputKwh>0)
    .reduce((best,d)=>distance(d)<distance(best)?d:best,decision);
}
// De voorspelling zoals die vooraf is vastgelegd; nooit achteraf herberekend of aangevuld.
function predictionOf(plan){
  if(!(plan.inputKwh>0)||!Number.isFinite(plan.estimatedSavingEur))return {};
  return {predictedSavingEur:plan.estimatedSavingEur,predictedInputKwh:plan.inputKwh,predictedSolarKwh:Number.isFinite(plan.solarKwh)?plan.solarKwh:null};
}
// Uitkomsten van oudere versies rekenden met uurgemiddelden en kunnen een besparing tonen die er niet was.
const hasAmounts=o=>o.method===METHOD&&[o.estimatedDifferenceEur,o.actualCostEur,o.directCostEur].every(Number.isFinite);
const MIN_SESSIONS=5,KWH_TOLERANCE=0.25;
// Eenzijdige 95%-grens (Student, 4 vrijheidsgraden); bij meer sessies is dit aan de voorzichtige kant.
const T95=2.132;
function excludedReason(o){
  if(o.followed==='unknown')return 'te weinig metingen van de laadpaal';
  if(o.followed==='not_charged')return 'niet geladen';
  if(o.followed!=='yes')return 'plan niet of deels gevolgd';
  if(!hasAmounts(o))return 'metingen of kwartierprijzen onvolledig';
  if(!Number.isFinite(o.predictedSavingEur)||!(o.predictedInputKwh>0)||!Number.isFinite(o.predictedSolarKwh))return 'geen voorspelling vastgelegd';
  if(o.predictedSolarKwh>0.05*o.predictedInputKwh)return 'plan rekende met zonnestroom';
  if(Math.abs(o.chargedKwh-o.predictedInputKwh)>KWH_TOLERANCE*o.predictedInputKwh)return 'andere hoeveelheid geladen dan gepland';
  return null;
}
// Toelichting bij elke reden hierboven. Alleen tekst: wat meetelt bepaalt excludedReason.
const EXPLANATIONS={
  'te weinig metingen van de laadpaal':'Er ontbreken te veel metingen om vast te stellen of en wanneer er is geladen.',
  'niet geladen':'Tussen het advies en de vertrektijd is minder dan 1 kWh geladen, dus er valt niets te vergelijken.',
  'plan niet of deels gevolgd':'Minder dan 80% van de geladen energie viel in de geadviseerde laadblokken.',
  'metingen of kwartierprijzen onvolledig':'Een bedrag vraagt voor elk kwartier tussen advies en vertrek een meting van de laadpaal en een eigen kwartierprijs. Oudere uitkomsten op uurgemiddelden tellen ook niet.',
  'geen voorspelling vastgelegd':'Bij het advies is geen volledige voorspelling bewaard. Die wordt niet achteraf berekend.',
  'plan rekende met zonnestroom':'Het plan verwachtte meer dan 5% zonnestroom. De vergelijking rekent alles als netstroom, dus voorspeld en gemeten passen niet bij elkaar.',
  'andere hoeveelheid geladen dan gepland':`De geladen energie week meer dan ${KWH_TOLERANCE*100}% af van wat het plan voorzag.`
};
// Voor één sessie: waarom hij niet meetelt, of null als hij wel meetelt.
function notCounted(o){const reason=excludedReason(o);return reason?{reason,explanation:EXPLANATIONS[reason]}:null;}
// Voorspeld verschil naast gemeten verschil, over precies dezelfde sessies. Referentie: dezelfde kWh direct laden tegen de gemeten kwartierprijzen.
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
    actualCostEur:sum('actualCostEur'),referenceCostEur:sum('directCostEur'),excluded,
    explanations:Object.fromEntries(Object.keys(excluded).map(reason=>[reason,EXPLANATIONS[reason]])),reference:'direct_charging_same_kwh_measured_prices',
    note:'Referentie: dezelfde kWh direct laden vanaf het moment van het advies, met het hoogste laadvermogen dat in die periode is gemeten en tegen de gemeten kwartierprijzen. Dat is berekend, niet gemeten. Zonnestroom tijdens het laden telt als netstroom.'};
}
module.exports={evaluatePlan,evaluateDue,compareSavings,notCounted,hasAmounts};
