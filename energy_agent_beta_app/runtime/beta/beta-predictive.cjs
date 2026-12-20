'use strict';
// Energiehuis Energy Agent BETA · voorspellende laag naast de ONGEWIJZIGDE productie-runtime. Alleen lezen: gebruikt de bestaande HomeAssistantReader (uitsluitend GET) en schrijft uitsluitend
// in de eigen datamap van de Beta-app (beta-predictive.json). Geen servicecalls, geen apparaatbediening, geen automatiseringen.
const path=require('node:path');
const {readJson,writeJsonAtomic}=require('../core/store.cjs');
const {buildSnapshot}=require('../predictive/snapshot.cjs');
const E=require('../predictive/forecast-evaluation.cjs');
const {seasonalBudget}=require('../predictive/seasonal-budget.cjs');
const {nextLocalTime,dateKey}=require('../energy/time.cjs');
const HOUR=3600e3,DAY=24*HOUR,MAX_RECORDS=300,BACKTEST_EVERY_MS=6*HOUR,DECISION_MIN_GAP_MS=30*60000;
const VERSION='0.5.0-beta.2';
const empty=()=>({schema:1,decisions:[],outcomes:[],backtest:null,backtestAt:null});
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
  vehicleInput(states){
    const map=this.config.vehicle||{},fields={},times={};
    for(const k of VEHICLE_FIELDS){const s=map[k]&&states[map[k]];fields[k]=s?{value:text(s),measuredAt:s.last_reported||s.last_updated||s.last_changed}:{value:null};}
    for(const k of VEHICLE_TIMES){const s=map[k]&&states[map[k]];times[k]=s?text(s):null;}
    return {fields,times};
  }
  priceHistory(now,days=28){return this.history.hourly('price',now-days*DAY,now,{minQuarters:2}).map(r=>({t:r.t,p:r.value}));}
  // Jaarbudget met seizoensverdeling (zie predictive/seasonal-budget.cjs). Het maanddoel is een gemiddelde, geen harde maandgrens.
  computeBudget(now,latest){
    const c=this.config,b=c.budget||{};
    if(!Number.isFinite(b.annualBudgetEur))return {status:'not_configured',reason:'geen jaarbudget ingesteld'};
    const costs=latest?.costs||{},toDate=[costs.electricityMonth,costs.gasMonth].filter(Number.isFinite).reduce((s,x)=>s+x,0);
    const fc=latest?.monthForecast;
    try{return seasonalBudget({now,annualBudgetEur:b.annualBudgetEur,startMonth:b.startMonth||1,history:this.history.data.months||{},userActuals:b.userActuals||{},userProfile:b.userProfile||null,
      gasConfigured:Boolean(c.entities.gasCostMonth),fixedMonthlyEur:c.fixedMonthlyEur||0,fixedIncluded:c.fixedCostsIncludedInSensors===true,fixedKnown:c.fixedCostsKnown===true,
      advancesByMonth:b.advancesByMonth||{},advanceMonthlyEur:b.advanceMonthlyEur??null,
      current:{toDateEur:Number.isFinite(costs.electricityMonth)||Number.isFinite(costs.gasMonth)?toDate:null,projectedEur:fc&&fc.quality==='indicative'&&Number.isFinite(fc.monthlyForecast)?fc.monthlyForecast:null}});}
    catch(error){return {status:'failed',reason:String(error.message||error)};}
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
    this.last={snap,now};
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
  payload(){
    const s=this.last?.snap,st=this.state;
    const ev=st.outcomes.filter(o=>o.status==='evaluated');
    const mean=f=>ev.length?ev.reduce((x,o)=>x+o[f],0)/ev.length:null;
    return {schema:'energy-agent-beta/1',version:VERSION,generatedAt:iso(this.last?.now??this.clock()),readOnly:true,snapshot:s?JSON.parse(JSON.stringify(s)):null,
      budget:this.budget||{status:'not_configured',reason:'nog niet berekend'},decisions:st.decisions.slice(-8).reverse().map(d=>({at:iso(d.decidedAt),outcome:d.outcome,reason:d.reason,latestSafeStart:d.latestSafeStart,recheckAt:d.recheckAt,expectedSavingEur:d.expectedSavingEur,pessimisticSavingEur:d.pessimisticSavingEur,bestKnownCostEur:d.bestKnownCostEur,evaluated:d.evaluated})),
      learning:{evaluatedDecisions:ev.length,meanAbsErrorEurKwh:mean('maeEurKwh'),meanBiasEurKwh:mean('biasEurKwh'),meanWithinBand:mean('withinBandShare'),backtest:st.backtest,
        note:ev.length?'Gebaseerd op echte, achteraf beoordeelde adviezen.':'Nog geen beoordeelde adviezen: er worden geen leerresultaten verzonnen.'},
      errors:[this.saveError,this.recordError].filter(Boolean)};
  }
}
module.exports={BetaPredictive,VERSION};
