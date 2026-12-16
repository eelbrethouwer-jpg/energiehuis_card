'use strict';
// Weergavemodel voor "AI Advies" (kaart en Ingress-pagina). Zuiver en deterministisch: leest alleen wat de agent al heeft opgeslagen.
// Verzint nooit gegevens: ontbreekt iets, dan staat dat er expliciet bij. Bedragen komen uitsluitend uit opgeslagen simulaties.
const {savingsSummary}=require('./intelligence.cjs');
const PRIORITY=Object.freeze({budget:1,goal:2,charge_plan:3,charge_advice:4,charge_timing:5,anomaly:6,standby:7,solar:8,practice:9});
const KIND_LABEL=Object.freeze({budget:'Maandbudget',goal:'Maanddoel',charge_plan:'Laadplan Cupra',charge_advice:'Laadadvies',charge_timing:'Laadmoment',anomaly:'Afwijkend verbruik',standby:'Sluipverbruik',solar:'Zonneoverschot',practice:'Praktijkruimte'});
const SOURCE_LABEL=Object.freeze({net:'P1 (net)',solar:'Zonnepanelen',charger:'Laadpaal',price:'Stroomprijs',house:'Huisverbruik',practice:'Praktijkruimte',gasCostMonth:'Gaskosten',waterToday:'Water'});
// Welke bronnen een advies nodig heeft; ontbreekt er één, dan daalt de betrouwbaarheid.
const NEEDS=Object.freeze({budget:['net'],goal:['net'],charge_plan:['price','charger'],charge_advice:['price','charger'],charge_timing:['price','charger'],anomaly:['house'],standby:['house'],solar:['net','solar'],practice:['practice']});
const STALE_HEARTBEAT_MS=180000;
const finite=n=>Number.isFinite(n)?n:null;

function dataQuality(latest,now){
  if(!latest||!latest.readings)return {overall:'unknown',sources:[],missing:[],stale:[],costs:null,priceValidation:null,reason:'Er is nog geen analyse met gegevens opgeslagen.'};
  const sources=Object.entries(latest.readings).filter(([,r])=>r&&r.quality!=='not_configured').map(([key,r])=>({key,label:SOURCE_LABEL[key]||key,quality:r.quality,measuredAt:r.measuredAt||null,lastSeen:r.lastSeen||null}));
  const missing=sources.filter(s=>s.quality==='missing'||s.quality==='unavailable').map(s=>s.label);
  const stale=sources.filter(s=>s.quality==='stale').map(s=>s.label);
  const measured=sources.filter(s=>s.quality==='measured').length;
  // Kosten: zonder gaskosten (of zonder stroomkosten) zijn maandkosten onvolledig; dat verlaagt de betrouwbaarheid expliciet.
  const c=latest.costs||{},gasState=latest.readings.gasCostMonth?.quality??'not_configured',elecState=latest.readings.electricityCostMonth?.quality??'not_configured';
  const costs={complete:c.complete===true,gas:gasState,electricity:elecState,missing:[...(elecState==='measured'?[]:['Stroomkosten (maand)']),...(gasState==='measured'?[]:['Gaskosten (maand)'])]};
  if(costs.missing.length&&!missing.includes('Gaskosten (maand)')&&gasState!=='measured')missing.push('Gaskosten (maand)'+(gasState==='not_configured'?' — niet ingesteld':''));
  const pv=latest.priceValidation&&latest.priceValidation.level?{level:latest.priceValidation.level,findings:(latest.priceValidation.findings||[]).filter(f=>f.severity!=='info').map(f=>f.message)}:null;
  let overall=!sources.length?'unknown':measured===sources.length?'good':measured===0?'poor':'partial';
  if(overall==='good'&&(!costs.complete||(pv&&pv.level!=='valid')))overall='partial';
  if(pv&&pv.level==='invalid'&&overall!=='unknown')overall='poor';
  const ageMin=Number.isFinite(Date.parse(latest.at))?Math.max(0,Math.round((now-Date.parse(latest.at))/60000)):null;
  return {overall,sources,missing,stale,costs,priceValidation:pv,analysisAgeMinutes:ageMin,priceFreshness:latest.chargingPlan?.priceSource?.freshness??latest.charging?.priceSource?.freshness??null};
}
function confidenceOf(item,dq){
  if(dq.overall==='unknown')return {level:'onbekend',why:['Geen gegevens van de laatste analyse.']};
  const needs=NEEDS[item.kind]||[];
  const bad=dq.sources.filter(s=>needs.includes(s.key)&&s.quality!=='measured');
  const absent=needs.filter(k=>!dq.sources.some(s=>s.key===k));
  const why=[];
  for(const s of bad)why.push(`${s.label}: ${s.quality==='stale'?'verouderd':'niet beschikbaar'}`);
  for(const k of absent)why.push(`${SOURCE_LABEL[k]||k}: niet ingesteld`);
  if(item.kind.startsWith('charge')&&dq.priceFreshness==='unverified')why.push('Actualiteit van de prijsverwachting is niet aantoonbaar');
  if(item.kind==='charge_plan'&&item.powerSource==='configured')why.push('Laadvermogen is de bovengrens, niet waargenomen (load balancing kan het verlagen)');
  if(item.kind==='charge_plan'&&item.powerSource==='observed')why.push('Rekent met het waargenomen laadvermogen');
  if(item.savingBasis==='simulation')why.push('Besparing is een simulatie, geen meting');
  // Kostenafhankelijke adviezen: zonder complete maandkosten is een prognose onbetrouwbaar en een drempelmelding hooguit een ondergrens.
  let cap=null;
  if((item.kind==='goal'||item.kind==='budget')&&dq.costs&&!dq.costs.complete){why.push(`${dq.costs.missing.join(' en ')} ontbreekt: maandkosten zijn onvolledig${item.kind==='budget'?' (de getoonde kosten zijn een ondergrens)':''}`);cap=item.kind==='goal'?'laag':'matig';}
  if(item.kind.startsWith('charge')&&dq.priceValidation){
    if(dq.priceValidation.level==='invalid'){cap='laag';why.push('Prijscontrole mislukt: '+dq.priceValidation.findings.join(' '));}
    else if(dq.priceValidation.level==='uncertain'){cap=cap||'matig';why.push('Prijscontrole onzeker: '+dq.priceValidation.findings.join(' '));}
  }
  let level=bad.length||absent.length?'laag':(dq.priceFreshness==='unverified'||item.savingBasis==='simulation')?'matig':'hoog';
  if(level==='hoog'&&dq.overall!=='good'){level='matig';why.push('Niet alle gegevensbronnen zijn volledig en actueel');}
  const rank={laag:0,matig:1,hoog:2};if(cap&&rank[cap]<rank[level])level=cap;
  return {level,why};
}
function calculationOf(item){
  if(item.savingBasis!=='simulation')return null;
  const base=finite(item.baselineCostEur),exp=finite(item.expectedCostEur);
  if(base===null||exp===null)return null;
  // Weergave in hele centen; het verschil komt uit de afgeronde bedragen zodat de getoonde som altijd klopt.
  const bc=Math.round(base*100),ec=Math.round(exp*100),diff=Math.max(0,bc-ec)/100;
  return {baselineCostEur:bc/100,expectedCostEur:ec/100,differenceEur:diff,kwh:finite(item.kwh),powerUsedKw:finite(item.powerUsedKw),blocks:Array.isArray(item.blocks)?item.blocks.map(b=>({start:b.start,end:b.end,kwh:finite(b.kwh),costEur:finite(b.costEur)})):null,
    text:'Directe start kost € '+(bc/100).toFixed(2).replace('.',',')+'; het voorgestelde schema kost € '+(ec/100).toFixed(2).replace('.',',')+' op de bekende prijzen. Verschil € '+diff.toFixed(2).replace('.',',')+' (simulatie).'};
}
function present(item,dq,now,reviews){
  const calc=calculationOf(item);
  return {id:item.id,kind:item.kind,kindLabel:KIND_LABEL[item.kind]||item.kind,title:item.title||'Advies',reason:item.reason||'',action:item.action||'',createdAt:item.createdAt,expiresAt:item.expiresAt||null,
    savingEur:item.savingBasis==='simulation'?(calc?calc.differenceEur:finite(item.estimatedSavingEur)):null,savingBasis:item.savingBasis==='simulation'?'simulation':'unknown',calculation:calc,confidence:confidenceOf(item,dq)};
}
// Betrouwbaarheid van het geheel (Home): nooit 'hoog' zolang kosten onvolledig zijn, bronnen ontbreken of de prijscontrole twijfelt.
function reliabilityOf(dq){
  if(dq.overall==='unknown')return {level:'onbekend',reasons:['Nog geen analyse beschikbaar']};
  const reasons=[];
  if(dq.missing.length)reasons.push('Ontbreekt: '+dq.missing.join(', '));
  if(dq.stale.length)reasons.push('Verouderd: '+dq.stale.join(', '));
  if(dq.costs&&!dq.costs.complete&&!reasons.some(r=>/Gaskosten|Stroomkosten/.test(r)))reasons.push(dq.costs.missing.join(' en ')+' ontbreekt');
  if(dq.priceValidation&&dq.priceValidation.level!=='valid')reasons.push('Prijscontrole: '+dq.priceValidation.findings.join(' '));
  return {level:dq.overall==='good'?'hoog':dq.overall==='poor'?'laag':'matig',reasons};
}

// Maandbudgetbewaking: toont wat bekend is en zegt expliciet wat ontbreekt. Een prognose is alleen "indicatief" als alle kostendelen bekend zijn;
// zonder gas is het een ondergrens, zonder voldoende historie is er geen prognose (nooit een verzonnen definitief bedrag).
function budgetOf(latest){
  const c=latest?.costs;if(!c||!Number.isFinite(c.targetEur))return {status:'onbekend',note:'Geen maandbudget of kosten beschikbaar.'};
  const known=Number.isFinite(c.knownMonthly)?c.knownMonthly:null,target=c.targetEur,complete=c.complete===true;
  const f=latest.monthForecast||{},q=f.quality;
  const forecast=known===null?null:q==='indicative'&&complete&&Number.isFinite(f.monthlyForecast)?{kind:'indicatief',eur:f.monthlyForecast,rangeEur:f.rangeEur||null}:
    q==='lower_bound'&&Number.isFinite(f.monthlyForecast)?{kind:'ondergrens',eur:f.monthlyForecast,note:'Onvolledig: '+((f.missing||['gas']).join(', '))+' ontbreekt; de werkelijke kosten zijn hoger of gelijk.'}:null;
  let status='onbekend';
  if(known!==null){const r=known/target;status=!complete?'onvolledig':r>=1?'overschreden':r>=0.8?'let_op':'op_koers';}
  return {targetEur:target,knownEur:known,complete,fraction:known===null?null:Math.round(known/target*1000)/1000,status,forecast,
    note:known===null?'Stroomkosten deze maand onbekend.':!complete?'Gaskosten of stroomkosten ontbreken: het getoonde bedrag is een ondergrens en er is geen definitieve prognose.':null};
}
// Mogelijke besparing zonder dubbeltelling: alle laadplannen betreffen DEZELFDE laadbehoefte, dus telt alleen het beste (persoonlijke) plan mee; nooit een som.
// Alleen simulaties; "gerealiseerd" staat apart en wordt nooit opgeteld bij "mogelijk".
function potentialSavings(active,savings){
  const charge=active.filter(x=>x.kind.startsWith('charge')&&x.savingBasis==='simulation'&&Number.isFinite(x.savingEur));
  const best=[...charge].sort((a,b)=>b.savingEur-a.savingEur)[0]||null;
  const items=charge.map(x=>({id:x.id,title:x.title,savingEur:x.savingEur,counted:best&&x.id===best.id,why:best&&x.id===best.id?'Beste laadplan':'Telt niet mee: zelfde laadbehoefte als het beste plan'}));
  const realised=Number.isFinite(savings?.estimatedRealisedEur)?{eur:savings.estimatedRealisedEur,count:savings.estimatedCount,basis:'geschat op gemeten uitkomsten; geen garantie'}:null;
  return {possibleEur:best?best.savingEur:null,basis:best?'simulation':'unknown',items,realised,rule:'Alleen het beste laadplan telt; overige adviezen hebben geen berekende besparing. Mogelijk en gerealiseerd worden nooit opgeteld.'};
}
function agentState(agent,now){
  if(!agent)return {state:'unavailable',label:'Niet verbonden'};
  const hb=Date.parse(agent.heartbeat||'');
  if(agent.status==='error')return {state:'error',label:'Fout',lastAnalysis:agent.lastAnalysis||null,heartbeat:agent.heartbeat||null};
  const live=agent.status==='active'&&Number.isFinite(hb)&&now-hb>=0&&now-hb<STALE_HEARTBEAT_MS;
  return {state:live?'live':'stale',label:live?'Actief':'Geen recente heartbeat',lastAnalysis:agent.lastAnalysis||null,heartbeat:agent.heartbeat||null,
    heartbeatAgeMinutes:Number.isFinite(hb)?Math.max(0,Math.round((now-hb)/60000)):null};
}
function buildView(data,now=Date.now()){
  const decisions=Array.isArray(data?.decisions)?data.decisions:[];
  const dq=dataQuality(data?.latest||null,now);
  const live=decisions.filter(x=>x&&!x.supersededBy&&(!x.expiresAt||Date.parse(x.expiresAt)>now)&&x.kind in PRIORITY);
  const rank=x=>(PRIORITY[x.kind]??99)*1e13-Date.parse(x.createdAt||0);
  const active=[...live].sort((a,b)=>rank(a)-rank(b)).map(x=>present(x,dq,now));
  const history=decisions.slice(-100).reverse().map(x=>({id:x.id,kind:x.kind,kindLabel:KIND_LABEL[x.kind]||x.kind,title:x.title||'Advies',reason:String(x.reason||'').slice(0,240),createdAt:x.createdAt,expiresAt:x.expiresAt||null,
    expired:!!x.expiresAt&&Date.parse(x.expiresAt)<=now,superseded:!!x.supersededBy,savingEur:x.savingBasis==='simulation'?finite(x.estimatedSavingEur):null,savingBasis:x.savingBasis==='simulation'?'simulation':'unknown',kwh:finite(x.kwh),powerSource:x.powerSource||null}));
  const historySummary={total:history.length,active:active.length,expired:history.filter(h=>h.expired&&!h.superseded).length,superseded:history.filter(h=>h.superseded).length};
  return {schema:1,agent:agentState(data?.agent,now),dataQuality:dq,reliability:reliabilityOf(dq),budget:budgetOf(data?.latest),potentialSavings:potentialSavings(active,savingsSummary(decisions,data?.outcomes||[])),top:active[0]||null,active,history,historySummary,
    note:'Alle bedragen zijn simulaties op bekende prijzen of onbekend; de agent kan niets aansturen.'};
}
module.exports={budgetOf,potentialSavings,reliabilityOf,buildView,dataQuality,confidenceOf,calculationOf,PRIORITY,KIND_LABEL};
