'use strict';
// Energiehuis Energy Agent BETA · voorspellende laag naast de ONGEWIJZIGDE productie-runtime. Alleen lezen: gebruikt de bestaande HomeAssistantReader (uitsluitend GET) en schrijft uitsluitend
// in de eigen datamap van de Beta-app (beta-predictive.json). Geen servicecalls, geen apparaatbediening, geen automatiseringen.
const path=require('node:path');
const {readJson,writeJsonAtomic}=require('../core/store.cjs');
const {buildSnapshot}=require('../predictive/snapshot.cjs');
const E=require('../predictive/forecast-evaluation.cjs');
const {seasonalBudget}=require('../predictive/seasonal-budget.cjs');
const {nextLocalTime,dateKey}=require('../energy/time.cjs');
const {discover,effectiveMapping}=require('./entity-discovery.cjs');
const {currentPrice}=require('../predictive/zonneplan-prices.cjs');
const {importStatistics}=require('./stats-import.cjs');
const {FINDINGS}=require('./findings.cjs');
const {summarize:summarizeUsage,usageProfile}=require('./historical-usage.cjs');
const {readYearComparison}=require('./year-statistics.cjs');
const {readUsageStatistics}=require('./usage-statistics.cjs');
const {readSolarHealth}=require('./solar-health.cjs');
const HOUR=3600e3,DAY=24*HOUR,MAX_RECORDS=300,BACKTEST_EVERY_MS=6*HOUR,DECISION_MIN_GAP_MS=30*60000;
const VERSION='0.5.0-beta.12';
const SOLAR_MAX_AGE_MS=36*HOUR;   // de import draait dagelijks
const empty=()=>({schema:1,decisions:[],outcomes:[],backtest:null,backtestAt:null,imports:null});
const iso=ms=>ms==null?null:new Date(ms).toISOString();
const text=s=>s&&typeof s.state==='string'?s.state:null;
// Entiteiten van het voertuig (opties). Een sensor-id mag ontbreken; ontbrekend blijft ontbrekend (nooit nul).
const VEHICLE_FIELDS=['socPct','capacityKwh','availableKwh','targetPct','odometerKm'],VEHICLE_TIMES=['lastContact','portalFile','receipt'];

class BetaPredictive{
  constructor({dir,config,history,clock=()=>Date.now(),file=null}){
    this.config=config;this.history=history;this.clock=clock;this.file=file||path.join(dir,'beta-predictive.json');
    this.state={...empty(),...readJson(this.file,empty())};
    if(!Array.isArray(this.state.decisions))this.state.decisions=[];if(!Array.isArray(this.state.outcomes))this.state.outcomes=[];
    this.last=null;
  }
  // Voertuigrollen: automatische herkenning (entity-discovery.cjs) aangevuld/overschreven door vehicle_entities_json. Een handmatige koppeling gaat altijd voor.
  mapVehicle(states){this.discovery=discover(states);this.effective=effectiveMapping(this.discovery,this.config.vehicle||{},states);return this.effective;}
  vehicleInput(states){
    const map=this.mapVehicle(states).mapping,fields={},times={};
    for(const k of VEHICLE_FIELDS){const s=map[k]&&states[map[k]];fields[k]=s?{value:text(s),measuredAt:s.last_reported||s.last_updated||s.last_changed}:{value:null};}
    for(const k of VEHICLE_TIMES){const s=map[k]&&states[map[k]];times[k]=s?text(s):null;}
    return {fields,times};
  }
  // Overige voertuig-/laadpaalstatus, ongewijzigd uit Home Assistant (alleen tonen; geen beslissing).
  vehicleStatus(states,now){
    const map=this.effective?.mapping||{},roles=['rangeKm','chargeStatus','chargeScenario','plugState','chargePowerKw','remainingChargeTime','chargedKwh','departureTimers','alfenPowerW','alfenStatus','alfenEnergyKwh'];
    const out={};
    for(const r of roles){const id=map[r],s=id&&states[id];if(!s)continue;const t=Date.parse(s.last_updated||'');out[r]={entity:id,state:String(s.state).slice(0,40),unit:s.attributes?.unit_of_measurement||null,ageMinutes:Number.isFinite(t)?Math.max(0,Math.round((now-t)/60000)):null,label:(require('./entity-discovery.cjs').ROLES[r]||{}).label||r};}
    return out;
  }
  // Prijshistorie uit de History; waarden in 1e-7 euro (Zonneplan) worden zoals in de kaart omgerekend, onaannemelijke waarden vervallen.
  priceHistory(now,days=28){return this.history.hourly('price',now-days*DAY,now,{minQuarters:2}).map(r=>({t:r.t,p:Math.abs(r.value)>10?r.value/1e7:r.value})).filter(r=>r.p>-5&&r.p<5);}
  // Jaarbudget met seizoensverdeling (zie predictive/seasonal-budget.cjs). Het maanddoel is een gemiddelde, geen harde maandgrens.
  computeBudget(now,latest){
    const c=this.config,b=c.budget||{};
    if(!Number.isFinite(b.annualBudgetEur))return {status:'not_configured',reason:'geen jaarbudget ingesteld'};
    const costs=latest?.costs||{},toDate=[costs.electricityMonth,costs.gasMonth].filter(Number.isFinite).reduce((s,x)=>s+x,0);
    const fc=latest?.monthForecast;
    try{return seasonalBudget({now,annualBudgetEur:b.annualBudgetEur,startMonth:b.startMonth||1,history:this.history.data.months||{},userActuals:b.userActuals||{},userProfile:b.userProfile||null,historyProfile:this.historyProfileShares(),
      gasConfigured:Boolean(c.entities.gasCostMonth),fixedMonthlyEur:c.fixedMonthlyEur||0,fixedIncluded:c.fixedCostsIncludedInSensors===true,fixedKnown:c.fixedCostsKnown===true,
      advancesByMonth:b.advancesByMonth||{},advanceMonthlyEur:b.advanceMonthlyEur??null,imported:this.state.imports?.months||{},contractStart:b.contractStart||null,
      current:{toDateEur:Number.isFinite(costs.electricityMonth)||Number.isFinite(costs.gasMonth)?toDate:null,projectedEur:fc&&fc.quality==='indicative'&&Number.isFinite(fc.monthlyForecast)?fc.monthlyForecast:null}});}
    catch(error){return {status:'failed',reason:String(error.message||error)};}
  }
  // Eénmalig en daarna dagelijks: historie uit langetermijnstatistieken (alleen lezen, idempotent). De aanroeper levert een StatsSocket met allowlist.
  async runImport(socket){
    const c=this.config,e={...c.entities};
    const res=await importStatistics({socket,entities:e,history:this.history,now:this.clock(),contractStart:c.budget?.contractStart||null});
    this.history.save?.({minIntervalMs:0});
    // Eigen historie uit de statistieken energiehuis:* (alleen lezen). Een fout hier blokkeert de rest van de import niet; bij geen resultaat blijft de vaste optie de terugval.
    try{const u=await readUsageStatistics({socket,now:this.clock()});this.state.usageStats={at:u.at,usage:u.usage,inventory:u.inventory,errors:u.errors};}
    catch(error){this.state.usageStats={at:new Date(this.clock()).toISOString(),usage:null,inventory:[],errors:[String(error.message||error)]};}
    // Gezondheidscheck zonnepanelen (dagelijks, alleen lezen). Een fout wordt getoond en levert nooit een melding over de panelen op.
    try{this.state.solarHealth=await readSolarHealth({socket,entity:e.solar,now:this.clock()});}
    catch(error){this.state.solarHealth={at:new Date(this.clock()).toISOString(),entity:e.solar||null,status:'insufficient',reason:'statistieken lezen mislukt: '+String(error.message||error),blocks:[]};}
    const prev=this.state.imports?.months||{};
    this.state.imports={at:res.at,inventory:res.inventory,price:res.price,skipped:res.months.skipped,errors:res.errors,months:{...prev,...res.months.imported}};   // zelfde maand: vervangen, nooit optellen
    try{writeJsonAtomic(this.file,this.state);}catch(error){this.saveError=String(error.message||error);}
    return this.state.imports;
  }
  // Opgeslagen beoordeling van de zonnepanelen; bij tonen gemarkeerd als verouderd wanneer ze niet meer bij de instellingen past of niet actueel is.
  solarHealthView(){
    const h=this.state.solarHealth;if(!h)return null;
    const age=this.clock()-Date.parse(h.at);
    const why=this.config.predictive?.importHistory===false?'de historie-import staat uit'
      :(h.entity||null)!==(this.config.entities?.solar||null)?'de zonnesensor is sindsdien gewijzigd'
      :!(age<=SOLAR_MAX_AGE_MS)?'de beoordeling is niet meer bijgewerkt':null;
    return why?{...h,stale:true,staleReason:why}:h;
  }
  // Seizoensverdeling uit de eigen historie (live of optie); alleen een verdeling, geen bedragen. null als de historie niet volledig is.
  historyProfileShares(){
    try{const u=this.state.usageStats?.usage||this.config.historicalUsage||null;return usageProfile(u,this.config.budget?.historyPrices||{})?.shares||null;}catch{return null;}
  }
  // Vergelijking met vorig jaar (alleen lezen). Een fout laat de vorige uitkomst staan en wordt getoond; er wordt niets verzonnen.
  async refreshYearComparison(socket){
    try{const r=await readYearComparison({socket,now:this.clock(),...(this.config.yearComparison||{})});this.yearCmp=r;}
    catch(error){this.yearCmp={...(this.yearCmp||{comparison:null,advice:[],inventory:[]}),errors:[String(error.message||error)],at:new Date(this.clock()).toISOString()};}
    return this.yearCmp;
  }
  // Voorrang: live uit de statistieken energiehuis:*; zo niet beschikbaar, dan de vaste app-optie; anders null.
  historicalUsageView(){
    const live=this.state.usageStats||null,fromStats=live?.usage?summarizeUsage(live.usage):null,fromOption=this.config.historicalUsage?summarizeUsage(this.config.historicalUsage):null;
    const base=fromStats||fromOption;if(!base)return null;                  // zonder bruikbare data geen paneel
    return {...base,origin:fromStats?'statistieken':'optie',statistics:live?{at:live.at,inventory:live.inventory,errors:live.errors}:null};
  }
  waitCount(departKey){return this.state.decisions.filter(d=>d.departKey===departKey&&d.outcome==='WAIT_AND_RECHECK').length;}
  tick(states,latest=null){
    const now=this.clock(),c=this.config,ch=c.charging||{},p=c.predictive||{};
    let departAt=null;try{departAt=ch.departureTime?nextLocalTime(now,ch.departureTime):null;}catch{}
    const departKey=departAt?dateKey(departAt):null;
    const snap=buildSnapshot({now,vehicle:this.vehicleInput(states),priceEntity:states[c.entities.price]||null,history:this.priceHistory(now),
      settings:{departureTime:ch.departureTime,maxChargeKw:ch.maxChargeKw,efficiency:ch.efficiency,targetPct:p.targetPct,definitionsProven:p.definitionsProven===true,fieldsFromVehicleReport:p.fieldsFromVehicleReport===true,manualNeededKwh:p.manualNeededKwh,priceMaxAgeMinutes:p.priceMaxAgeMinutes,advisor:{sessionKwh:ch.sessionKwh}},
      waitCount:departKey?this.waitCount(departKey):0});
    this.budget=this.computeBudget(now,latest);
    this.record(snap,now,departKey);this.evaluateDue(now);this.maybeBacktest(now);
    this.statusNow=this.vehicleStatus(states,now);this.last={snap,now};
    try{writeJsonAtomic(this.file,this.state);}catch(error){this.saveError=String(error.message||error);}
    return this.payload();
  }
  // Beslisrecord alleen bij een nieuw advies of na een half uur; diep bevroren kopie via snapshotDecision, opgeslagen als gewone JSON.
  record(snap,now,departKey){
    const a=snap.advice,last=this.state.decisions.at(-1);
    if(!a||!a.outcome)return;
    if(last&&last.departKey===departKey&&last.outcome===a.outcome&&now-last.decidedAt<DECISION_MIN_GAP_MS)return;
    try{
      const rec=E.snapshotDecision({id:`${now}-${a.outcome}`,decidedAt:now,advice:a,forecast:snap.internals.forecast.generatedAt?snap.internals.forecast:null,knownSlots:snap.internals.known});
      this.state.decisions.push({...JSON.parse(JSON.stringify(rec)),departKey,reason:a.reason,recheckAt:a.recheckAt||null,latestSafeStart:a.latestSafeStart||null,bestKnownCostEur:a.bestKnown?.costEur??null,evaluated:false});
      this.state.decisions=this.state.decisions.slice(-MAX_RECORDS);
    }catch(error){this.recordError=String(error.message||error);}
  }
  evaluateDue(now){
    const actual=this.priceHistory(now,60);
    for(const d of this.state.decisions){
      if(d.evaluated||!d.forecastHours.length)continue;
      const r=E.evaluateDecision(d,actual,now);
      if(r.status==='evaluated'){d.evaluated=true;this.state.outcomes.push({...r,decidedAt:d.decidedAt,outcome:d.outcome});}
    }
    this.state.outcomes=this.state.outcomes.slice(-MAX_RECORDS);
  }
  maybeBacktest(now){
    if(this.state.backtestAt&&now-this.state.backtestAt<BACKTEST_EVERY_MS)return;
    const h=this.priceHistory(now,90);
    this.state.backtest=h.length?E.backtest({history:h,startAt:h[0].t+14*DAY,endAt:now}):{status:'insufficient_data',folds:0,verdict:'geen leerresultaat: geen prijshistorie'};
    this.state.backtestAt=now;
  }
  management(){
    const s=this.last?.snap,eff=this.effective||{mapping:{},source:{},problems:[]},d=this.discovery||{roles:{},unmapped:[],notes:[],candidates:[]},hist=this.history?.data?.hours||{},imp=this.state.imports;
    const keys=Object.keys(hist).sort(),priceHours=keys.filter(k=>hist[k].price&&hist[k].price.some(v=>v!==null)).length;
    const e=this.config.entities||{};
    return {
      sources:[['price','Zonneplan-prijs'],['net','P1 (net)'],['solar','GoodWe zonnepanelen'],['charger','Alfen laadvermogen'],['house','Huisverbruik'],['electricityCostMonth','Elektriciteitskosten maand'],['gasCostMonth','Gaskosten maand'],['gasToday','Gas vandaag']].map(([k,l])=>({role:k,label:l,entity:e[k]||null,configured:!!e[k]})),
      sensors:{mapping:eff.mapping,source:eff.source,problems:eff.problems,unmapped:d.unmapped,notes:d.notes,roles:Object.fromEntries(Object.entries(d.roles).map(([r,v])=>[r,{label:v.label,chosen:v.chosen?{entity:v.chosen.entity,confidence:v.chosen.confidence,reason:v.chosen.reason}:null,alternatives:(v.candidates||[]).filter(c=>c.entity!==v.chosen?.entity).slice(0,3).map(c=>c.entity),ambiguous:!!v.ambiguous}])),candidates:(d.candidates||[]).slice(0,80)},
      history:{hours:keys.length,priceHours,firstHour:keys[0]||null,lastHour:keys.at(-1)||null,monthsMeasured:Object.keys(this.history?.data?.months||{}).length,monthsImported:Object.keys(imp?.months||{}).length,retentionDays:this.config.historyRetentionDays||90,import:imp?{at:imp.at,inventory:imp.inventory,price:imp.price,skipped:imp.skipped,errors:imp.errors}:null},
      diagnostics:{price:s?{problems:s.prices.problems,health:s.prices.health,details:s.prices.diagnostics,currentPriceEurKwh:s.prices.currentPriceEurKwh}:null,errors:[this.saveError,this.recordError].filter(Boolean)},
      historicalUsage:this.historicalUsageView(),
      version:{app:VERSION,channel:'beta-apps',productionAppUntouched:true,readOnly:true},
      findings:FINDINGS};
  }
  payload(){
    const s=this.last?.snap,st=this.state;
    const ev=st.outcomes.filter(o=>o.status==='evaluated');
    const mean=f=>ev.length?ev.reduce((x,o)=>x+o[f],0)/ev.length:null;
    return {schema:'energy-agent-beta/1',version:VERSION,generatedAt:iso(this.last?.now??this.clock()),readOnly:true,yearComparison:this.yearCmp||null,solarHealth:this.solarHealthView(),snapshot:s?JSON.parse(JSON.stringify(s)):null,
      budget:this.budget||{status:'not_configured',reason:'nog niet berekend'},vehicleStatus:this.statusNow||{},management:this.management(),decisions:st.decisions.slice(-8).reverse().map(d=>({at:iso(d.decidedAt),outcome:d.outcome,reason:d.reason,latestSafeStart:d.latestSafeStart,recheckAt:d.recheckAt,expectedSavingEur:d.expectedSavingEur,pessimisticSavingEur:d.pessimisticSavingEur,bestKnownCostEur:d.bestKnownCostEur,evaluated:d.evaluated})),
      learning:{evaluatedDecisions:ev.length,meanAbsErrorEurKwh:mean('maeEurKwh'),meanBiasEurKwh:mean('biasEurKwh'),meanWithinBand:mean('withinBandShare'),backtest:st.backtest,
        note:ev.length?'Gebaseerd op echte, achteraf beoordeelde adviezen.':'Nog geen beoordeelde adviezen: er worden geen leerresultaten verzonnen.'},
      errors:[this.saveError,this.recordError].filter(Boolean)};
  }
}
module.exports={BetaPredictive,VERSION};
