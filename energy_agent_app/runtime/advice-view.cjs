'use strict';
// Weergavemodel voor "AI Advies" (kaart en Ingress-pagina). Zuiver en deterministisch: leest alleen wat de agent al heeft opgeslagen.
// Verzint nooit gegevens: ontbreekt iets, dan staat dat er expliciet bij. Bedragen komen uitsluitend uit opgeslagen simulaties.
const PRIORITY=Object.freeze({budget:1,goal:2,charge_plan:3,charge_advice:4,charge_timing:5,anomaly:6,standby:7,solar:8,practice:9});
const KIND_LABEL=Object.freeze({budget:'Maandbudget',goal:'Maanddoel',charge_plan:'Laadplan Cupra',charge_advice:'Laadadvies',charge_timing:'Laadmoment',anomaly:'Afwijkend verbruik',standby:'Sluipverbruik',solar:'Zonneoverschot',practice:'Praktijkruimte'});
const SOURCE_LABEL=Object.freeze({net:'P1 (net)',solar:'Zonnepanelen',charger:'Laadpaal',price:'Stroomprijs',house:'Huisverbruik',practice:'Praktijkruimte',gasCostMonth:'Gaskosten',waterToday:'Water'});
// Welke bronnen een advies nodig heeft; ontbreekt er één, dan daalt de betrouwbaarheid.
const NEEDS=Object.freeze({budget:['net'],goal:['net'],charge_plan:['price','charger'],charge_advice:['price','charger'],charge_timing:['price','charger'],anomaly:['house'],standby:['house'],solar:['net','solar'],practice:['practice']});
const STALE_HEARTBEAT_MS=180000;
const finite=n=>Number.isFinite(n)?n:null;

function dataQuality(latest,now){
  if(!latest||!latest.readings)return {overall:'unknown',sources:[],missing:[],stale:[],reason:'Er is nog geen analyse met gegevens opgeslagen.'};
  const sources=Object.entries(latest.readings).filter(([,r])=>r&&r.quality!=='not_configured').map(([key,r])=>({key,label:SOURCE_LABEL[key]||key,quality:r.quality,measuredAt:r.measuredAt||null,lastSeen:r.lastSeen||null}));
  const missing=sources.filter(s=>s.quality==='missing'||s.quality==='unavailable').map(s=>s.label);
  const stale=sources.filter(s=>s.quality==='stale').map(s=>s.label);
  const measured=sources.filter(s=>s.quality==='measured').length;
  const overall=!sources.length?'unknown':measured===sources.length?'good':measured===0?'poor':'partial';
  const ageMin=Number.isFinite(Date.parse(latest.at))?Math.max(0,Math.round((now-Date.parse(latest.at))/60000)):null;
  return {overall,sources,missing,stale,analysisAgeMinutes:ageMin,priceFreshness:latest.chargingPlan?.priceSource?.freshness??latest.charging?.priceSource?.freshness??null};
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
  const level=bad.length||absent.length?'laag':(dq.priceFreshness==='unverified'||item.savingBasis==='simulation')?'matig':'hoog';
  return {level,why};
}
function calculationOf(item){
  if(item.savingBasis!=='simulation')return null;
  const base=finite(item.baselineCostEur),exp=finite(item.expectedCostEur);
  if(base===null||exp===null)return null;
  return {baselineCostEur:base,expectedCostEur:exp,differenceEur:Math.round((base-exp)*100)/100,kwh:finite(item.kwh),powerUsedKw:finite(item.powerUsedKw),blocks:Array.isArray(item.blocks)?item.blocks.map(b=>({start:b.start,end:b.end,kwh:finite(b.kwh),costEur:finite(b.costEur)})):null,
    text:'Directe start kost € '+base.toFixed(2).replace('.',',')+'; het voorgestelde schema kost € '+exp.toFixed(2).replace('.',',')+' op de bekende prijzen. Verschil € '+(base-exp).toFixed(2).replace('.',',')+' (simulatie).'};
}
function present(item,dq,now,reviews){
  const calc=calculationOf(item);
  return {id:item.id,kind:item.kind,kindLabel:KIND_LABEL[item.kind]||item.kind,title:item.title||'Advies',reason:item.reason||'',action:item.action||'',createdAt:item.createdAt,expiresAt:item.expiresAt||null,
    savingEur:item.savingBasis==='simulation'?finite(item.estimatedSavingEur):null,savingBasis:item.savingBasis==='simulation'?'simulation':'unknown',calculation:calc,confidence:confidenceOf(item,dq)};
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
  const history=decisions.slice(-50).reverse().map(x=>({id:x.id,kind:x.kind,kindLabel:KIND_LABEL[x.kind]||x.kind,title:x.title||'Advies',createdAt:x.createdAt,expiresAt:x.expiresAt||null,
    expired:!!x.expiresAt&&Date.parse(x.expiresAt)<=now,superseded:!!x.supersededBy,savingEur:x.savingBasis==='simulation'?finite(x.estimatedSavingEur):null}));
  return {schema:1,agent:agentState(data?.agent,now),dataQuality:dq,top:active[0]||null,active,history,
    note:'Alle bedragen zijn simulaties op bekende prijzen of onbekend; de agent kan niets aansturen.'};
}
module.exports={buildView,dataQuality,confidenceOf,calculationOf,PRIORITY,KIND_LABEL};
