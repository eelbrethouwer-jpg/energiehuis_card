'use strict';
// Energiehuis Energy Agent BETA · voorspellende laag naast de ONGEWIJZIGDE productie-runtime. Alleen lezen: gebruikt de bestaande HomeAssistantReader (uitsluitend GET) en schrijft uitsluitend
// in de eigen datamap van de Beta-app (beta-predictive.json). Geen servicecalls, geen apparaatbediening, geen automatiseringen.
const fs=require('node:fs'),path=require('node:path');
const {readJson,writeJsonAtomic}=require('../core/store.cjs');
const {buildSnapshot}=require('../predictive/snapshot.cjs');
const E=require('../predictive/forecast-evaluation.cjs');
const {evaluateMethods}=require('../predictive/price-learning.cjs');
const {practiceInHouse}=require('../energy/patterns.cjs');
const {bestUsageWeather}=require('../predictive/usage-weather.cjs');
const {adviceList,weatherStatus,weatherOverview}=require('./advice-list.cjs');
const {seasonalBudget}=require('../predictive/seasonal-budget.cjs');
const {nextLocalTime,dateKey}=require('../energy/time.cjs');
const {discover,effectiveMapping}=require('./entity-discovery.cjs');
const {currentPrice}=require('../predictive/zonneplan-prices.cjs');
const {importStatistics}=require('./stats-import.cjs');
const {FINDINGS}=require('./findings.cjs');
const {summarize:summarizeUsage,usageProfile}=require('./historical-usage.cjs');
const {readYearComparison}=require('./year-statistics.cjs');
const {readUsageStatistics}=require('./usage-statistics.cjs');
const floor=require('../predictive/floor-heating.cjs');
const {readFloorSeries}=require('./floor-statistics.cjs');
const boiler=require('../predictive/boiler.cjs');
const {applianceAdvice}=require('../predictive/appliance-advice.cjs');
const {readBoiler}=require('./boiler-source.cjs');
const HOUR=3600e3,DAY=24*HOUR,MAX_RECORDS=300,BACKTEST_EVERY_MS=6*HOUR,DECISION_MIN_GAP_MS=30*60000;
const VERSION='0.5.0-beta.27';
const empty=()=>({schema:1,decisions:[],outcomes:[],backtest:null,backtestAt:null,priceLearning:null,evaluationRule:2,imports:null});
const iso=ms=>ms==null?null:new Date(ms).toISOString();
const text=s=>s&&typeof s.state==='string'?s.state:null;
// Entiteiten van het voertuig (opties). Een sensor-id mag ontbreken; ontbrekend blijft ontbrekend (nooit nul).
const VEHICLE_FIELDS=['socPct','capacityKwh','availableKwh','targetPct','odometerKm'],VEHICLE_TIMES=['lastContact','portalFile','receipt'];

class BetaPredictive{
  constructor({dir,config,history,clock=()=>Date.now(),file=null}){
    this.config=config;this.history=history;this.clock=clock;this.file=file||path.join(dir,'beta-predictive.json');
    // Een afgekapt of leeg bestand mag de start niet blokkeren: het wordt apart bewaard en de Beta begint opnieuw.
    const none={},existed=fs.existsSync(this.file),at=clock(),stored=readJson(this.file,none,{recoverCorrupt:true,clock:()=>at}),fresh=stored===none;
    this.state={...empty(),...stored};
    if(!Array.isArray(this.state.decisions))this.state.decisions=[];if(!Array.isArray(this.state.outcomes))this.state.outcomes=[];
    // Tot en met beta.12 gold een advies al als beoordeeld na het eerste verwachte uur. Die uitkomsten vervallen; de vastgelegde adviezen worden opnieuw en volledig beoordeeld.
    if(!fresh&&stored.evaluationRule!==2){this.state.outcomes=[];for(const d of this.state.decisions)d.evaluated=false;this.state.evaluationRule=2;}
    // Vloerverwarming staat in een eigen bestand: het wordt eens per uur geschreven, niet bij elke berekening.
    this.floorFile=path.join(path.dirname(this.file),'beta-floor-heating.json');
    const kept=readJson(this.floorFile,null,{recoverCorrupt:true,clock});this.floor={schema:1,days:{},readAt:null,warm:null,problems:[],...(kept?.schema===1?kept:{})};this.floorError=null;this.outdoor=null;
    this.boilerFile=path.join(path.dirname(this.file),'beta-boiler.json');
    const keptBoiler=readJson(this.boilerFile,null,{recoverCorrupt:true,clock});this.boiler={schema:1,days:{},readAt:null,rate:null,problems:[],...(keptBoiler?.schema===1?keptBoiler:{})};this.boilerError=null;
    this.last=null;this.usageWeather={};this.usageAt=null;this.weather=null;this.weatherError=null;this.climate=null;this.climateError=null;
    if(existed&&fresh){
      // Vastgelegd in het nieuwe bestand en meteen weggeschreven, zodat de melding op de pagina een herstart overleeft.
      this.state.unreadable={at:iso(at),file:`${path.basename(this.file)}.corrupt-${at}`};
      console.error(`Energy Agent Beta: ${path.basename(this.file)} was beschadigd en is bewaard als ${this.state.unreadable.file}; de laadadviezen beginnen opnieuw.`);
      try{writeJsonAtomic(this.file,this.state);}catch(error){this.saveError=String(error.message||error);}
    }
  }
  setWeather(weather){this.weather=weather;this.weatherError=null;this.state.priceLearning=null;}      // nieuwe verwachting: opnieuw toetsen
  setClimate(climate){this.climate=climate;this.climateError=null;}                                     // landelijke temperatuur van het afgelopen jaar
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
  // Per kwartier omrekenen en dan pas middelen: live (1e-7 euro) en geïmporteerde (euro) kwartieren kunnen in hetzelfde uur staan.
  priceHistory(now,days=28){
    const out=[];
    for(const [key,hour] of Object.entries(this.history.data.hours)){
      const t=Date.parse(key);if(t<now-days*DAY||t>=now)continue;
      const v=(hour.price||[]).filter(x=>x!==null).map(x=>Math.abs(x)>10?x/1e7:x);
      if(v.length>=2){const p=v.reduce((a,b)=>a+b,0)/v.length;if(p>-5&&p<5)out.push({t,p});}
    }
    return out.sort((a,b)=>a.t-b.t);
  }
  // Toetst de methoden opnieuw bij een nieuwe dag, nieuw weer, een import of na zes uur.
  learnPrices(now){
    const l=this.state.priceLearning;
    if(l&&l.forDay===dateKey(now)&&now-l.at<BACKTEST_EVERY_MS)return l.evaluation;
    const evaluation=evaluateMethods({history:this.priceHistory(now,60),weather:this.weather,now});
    this.state.priceLearning={at:now,forDay:dateKey(now),evaluation};return evaluation;
  }
  // Verwachte wind en zon per dag, naast het gemiddelde van de afgelopen 28 dagen (globale GW, alleen tonen).
  weatherView(now){
    const enabled=this.config.weatherForecast!==false,w=this.weather;
    if(!w)return {enabled,available:false,error:this.weatherError,days:[]};
    const by={},past=[];
    for(const [k,x] of Object.entries(w.hours)){const t=Number(k);if(t>=now-28*DAY&&t<now)past.push(x);if(dateKey(t)>=dateKey(now))(by[dateKey(t)]||=[]).push(x);}
    const avg=(a,f)=>a.length?a.reduce((s,x)=>s+x[f],0)/a.length:null;
    return {enabled,available:true,error:this.weatherError,fetchedAt:iso(w.fetchedAt),usual:{windGw:avg(past,'wind'),solarGw:avg(past,'solar')},
      days:Object.entries(by).sort(([a],[b])=>a.localeCompare(b)).filter(([,v])=>v.length>=20).slice(0,6).map(([day,v])=>({day,windGw:avg(v,'wind'),solarGw:avg(v,'solar')}))};
  }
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
    this.state.priceLearning=null;
    const prev=this.state.imports?.months||{};
    this.state.imports={at:res.at,inventory:res.inventory,price:res.price,skipped:res.months.skipped,errors:res.errors,months:{...prev,...res.months.imported}};   // zelfde maand: vervangen, nooit optellen
    try{writeJsonAtomic(this.file,this.state);}catch(error){this.saveError=String(error.message||error);}
    return this.state.imports;
  }
  // Seizoensverdeling uit de eigen historie (live of optie); alleen een verdeling, geen bedragen. null als de historie niet volledig is.
  historyProfileShares(){
    try{const u=this.state.usageStats?.usage||this.config.historicalUsage||null;return usageProfile(u,this.config.budget?.historyPrices||{})?.shares||null;}catch{return null;}
  }
  // Vergelijking met vorig jaar (alleen lezen). Een fout laat de vorige uitkomst staan en wordt getoond; er wordt niets verzonnen.
  // Gas, praktijk en huis tegenover normaal bij deze buitentemperatuur. Zonder enige nieuwe meting blijft het vorige oordeel staan tot het verloopt.
  judgeWeather({channels,temperature,house}){
    const now=this.clock(),practice=channels?.practiceImportKwh;this.outdoor=temperature||null;
    // De huissensor kan de praktijkruimte meetellen: dan alleen uren waarvan beide bekend zijn, met de praktijk eraf.
    if(house&&practiceInHouse(this.history,now)!==false)house=new Map([...house].filter(([t])=>practice?.has(t)).map(([t,v])=>[t,Math.max(0,v-practice.get(t))]));
    const usage={gas:channels?.gasM3,practice,house};if(!Object.values(usage).some(m=>m?.size))return;
    const national=this.weather?.temperature?new Map(Object.entries(this.weather.temperature).map(([t,v])=>[Number(t),v])):null;
    for(const [channel,u] of Object.entries(usage))this.usageWeather[channel]=bestUsageWeather({channel,usage:u,own:temperature,national,now});
    this.usageAt=now;
  }
  advice(decisions,latest=null,now=this.clock()){return {advice:adviceList({weather:this.usageWeather,weatherAt:this.usageAt,yearComparison:this.yearCmp,decisions,latest,floor:floor.floorAdvice(this.floorView(now)),boiler:boiler.boilerAdvice(this.boilerView(now)),now}),practiceWeather:weatherStatus(this.usageWeather.practice),usageWeather:weatherOverview(this.usageWeather)};}
  async refreshYearComparison(socket){
    try{const r=await readYearComparison({socket,now:this.clock(),...(this.config.yearComparison||{}),houseId:this.config.entities?.house||null,national:this.climate,onData:d=>this.judgeWeather(d)});this.yearCmp=r;}
    catch(error){this.yearCmp={...(this.yearCmp||{comparison:null,advice:[],inventory:[]}),errors:[String(error.message||error)],at:new Date(this.clock()).toISOString()};}
    return this.yearCmp;
  }
  // Stroomprijs in het kwartier waarin een cyclus begint; null als die niet bekend is.
  priceAt(t){const h=this.history.data.hours[new Date(Math.floor(t/HOUR)*HOUR).toISOString()],v=h?.price?.[Math.floor(t%HOUR/900000)];return Number.isFinite(v)?(Math.abs(v)>10?v/1e7:v):null;}
  // Vloerverwarming: leest de laatste dagen opnieuw en vervangt ze; na een onderbreking zo ver terug als de 5-minutengegevens meestal gaan. Een fout laat de bewaarde dagen staan.
  async refreshFloor(socket){
    const now=this.clock(),since=Date.parse(this.floor.readAt||''),before=floor.learnedFrom(this.floor.days,now,floor.CFG);
    // Zolang het vermogen van de badkamervloer niet geleerd is, steeds de hele periode: alleen samen zijn de cycli te herkennen.
    const days=before.learned.ready&&Number.isFinite(since)?Math.min(10,Math.max(2,Math.ceil((now-since)/DAY)+2)):10;
    try{
      const {series,problems}=await readFloorSeries({socket,entities:this.config.entities||{},from:floor.dayStart(now,days)-6*HOUR,now});
      const national=this.weather?.temperature?new Map(Object.entries(this.weather.temperature).map(([t,v])=>[Number(t),v])):null;
      const fresh=floor.measureDays({series,now,days,learnedW:before.learned.w,priceAt:t=>this.priceAt(t),outdoor:this.outdoor||national});
      const kept=floor.mergeDays(this.floor.days,fresh,now),learned=floor.learnedFrom(kept,now,floor.CFG).practice;
      this.floor={schema:1,days:kept,readAt:iso(now),warm:floor.heatingWhileWarm({series,now,learned}),problems};this.floorError=null;
      writeJsonAtomic(this.floorFile,this.floor);
    }catch(error){this.floorError=String(error.message||error);}
  }
  floorView(now=this.clock()){return {...floor.floorView({stored:this.floor.days,now,warm:this.floor.warm,asOf:this.floor.readAt,problems:this.floor.problems}),error:this.floorError};}
  // Cv-ketel: leest de laatste dagen opnieuw en vervangt ze, net als bij de vloerverwarming. Daarna het verwarmingsgas tegenover de buitentemperatuur.
  async refreshBoiler(socket,reader){
    const now=this.clock(),since=Date.parse(this.boiler.readAt||''),days=Number.isFinite(since)?Math.min(10,Math.max(2,Math.ceil((now-since)/DAY)+1)):10;
    try{
      const {rows,meter,problems}=await readBoiler({socket,reader,from:floor.dayStart(now,days)-6*HOUR,now});
      const kept=boiler.mergeDays(this.boiler.days,boiler.measureDays({rows,meter,now,days}),now,this.boiler.rate),rate=boiler.learnRate(kept,now).rate||this.boiler.rate;
      this.boiler={schema:1,days:kept,readAt:iso(now),rate,problems};this.boilerError=null;writeJsonAtomic(this.boilerFile,this.boiler);
      const national=this.weather?.temperature?new Map(Object.entries(this.weather.temperature).map(([t,v])=>[Number(t),v])):null;
      this.usageWeather.heating=bestUsageWeather({channel:'heating',usage:boiler.heatingUsage(kept,rate),own:this.outdoor,national,now});this.usageAt??=now;
    }catch(error){this.boilerError=String(error.message||error);}
  }
  boilerView(now=this.clock()){return {...boiler.boilerView({stored:this.boiler.days,now,rate:this.boiler.rate,asOf:this.boiler.readAt,problems:this.boiler.problems}),error:this.boilerError};}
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
    const snap=buildSnapshot({now,vehicle:this.vehicleInput(states),priceEntity:states[c.entities.price]||null,history:this.priceHistory(now),learning:{evaluation:this.learnPrices(now),weather:this.weather},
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
      diagnostics:{price:s?{problems:s.prices.problems,health:s.prices.health,details:s.prices.diagnostics,currentPriceEurKwh:s.prices.currentPriceEurKwh}:null,
        notices:this.state.unreadable?[`Eerdere laadadviezen en leerresultaten konden niet gelezen worden (${dateKey(Date.parse(this.state.unreadable.at))}). Het beschadigde bestand is bewaard als ${this.state.unreadable.file}.`]:[],errors:[this.saveError,this.recordError].filter(Boolean)},
      historicalUsage:this.historicalUsageView(),
      version:{app:VERSION,channel:'beta-apps',productionAppUntouched:true,readOnly:true},
      findings:FINDINGS};
  }
  // Wasmachine en vaatwasser: voordeligste start morgenochtend op de bevestigde prijzen van de laatste momentopname.
  appliances(){
    if(!this.last)return null;const {snap,now}=this.last;
    return applianceAdvice({now,known:snap.internals.known,priceProblem:snap.prices.problems[0]?.uitleg||null});
  }
  payload(){
    const s=this.last?.snap,st=this.state;
    const ev=st.outcomes.filter(o=>o.status==='evaluated');
    const mean=f=>ev.length?ev.reduce((x,o)=>x+o[f],0)/ev.length:null;
    return {schema:'energy-agent-beta/1',version:VERSION,generatedAt:iso(this.last?.now??this.clock()),readOnly:true,yearComparison:this.yearCmp||null,floorHeating:this.floorView(this.last?.now??this.clock()),boiler:this.boilerView(this.last?.now??this.clock()),weather:this.weatherView(this.last?.now??this.clock()),snapshot:s?JSON.parse(JSON.stringify(s)):null,appliances:this.appliances(),
      budget:this.budget||{status:'not_configured',reason:'nog niet berekend'},vehicleStatus:this.statusNow||{},management:this.management(),decisions:st.decisions.slice(-8).reverse().map(d=>({at:iso(d.decidedAt),outcome:d.outcome,reason:d.reason,latestSafeStart:d.latestSafeStart,recheckAt:d.recheckAt,expectedSavingEur:d.expectedSavingEur,pessimisticSavingEur:d.pessimisticSavingEur,bestKnownCostEur:d.bestKnownCostEur,evaluated:d.evaluated})),
      learning:{evaluatedDecisions:ev.length,meanAbsErrorEurKwh:mean('maeEurKwh'),meanBiasEurKwh:mean('biasEurKwh'),meanWithinBand:mean('withinBandShare'),backtest:st.backtest,prices:st.priceLearning?{...st.priceLearning.evaluation,daily:st.priceLearning.evaluation.daily.slice(-14).reverse(),usedNow:s?.prices.forecastMethod||null,effect:s?.prices.weatherEffect||null}:null,
        note:ev.length?'Gebaseerd op echte, achteraf beoordeelde adviezen.':'Nog geen beoordeelde adviezen: er worden geen leerresultaten verzonnen.'},
      errors:[this.saveError,this.recordError].filter(Boolean)};
  }
}
module.exports={BetaPredictive,VERSION};
