'use strict';
// Energiehuis Energy Agent BETA. Eigen data (/data van DEZE app), eigen poort, alleen lezen. Raakt de productie-app en haar bestanden niet.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {validateConfig}=require('./runtime/lib.cjs');
const dataDir=process.env.EH_APP_DATA_DIR||'/data';
const options=JSON.parse(fs.readFileSync(process.env.EH_APP_OPTIONS||path.join(dataDir,'options.json'),'utf8'));
if(!options.ha_token||typeof options.ha_token!=='string')throw Error('Configureer eerst een Home Assistant toegangstoken in de app opties');
const parse=(text,name,fallback)=>{try{const v=JSON.parse(text||fallback);if(!v||typeof v!=='object'||Array.isArray(v))throw 0;return v;}catch{throw Error(`${name} moet een geldig JSON-object zijn`);}};
const entities=parse(options.entities_json,'entities_json','{}'),vehicle=parse(options.vehicle_entities_json,'vehicle_entities_json','{}');
const electricitySources=parse(options.electricity_sources_json,'electricity_sources_json','{}');
if(Object.keys(electricitySources).some(k=>!['behindP1','solar','ev'].includes(k))||
   (electricitySources.behindP1!==undefined&&typeof electricitySources.behindP1!=='boolean'))throw Error('Ongeldige elektriciteitsbronnen');
for(const role of ['solar','ev']){
  const spec=electricitySources[role]||{};
  if(typeof spec!=='object'||Array.isArray(spec)||Object.entries(spec).some(([kind,ids])=>!['history','live'].includes(kind)||!Array.isArray(ids)||ids.length>4||ids.some(id=>typeof id!=='string'||!/^[a-z_]+[.:][a-z0-9_]+$/.test(id))))
    throw Error('electricity_sources_json: gebruik per bron lijsten met statistiek-ID’s');
}
const waterSources=parse(options.water_sources_json,'water_sources_json','{}');
for(const [kind,ids] of Object.entries(waterSources)){
  if(!['history','live'].includes(kind)||!Array.isArray(ids)||ids.length>4||ids.some(id=>typeof id!=='string'||!/^[a-z_]+[.:][a-z0-9_]+$/.test(id)))
    throw Error('water_sources_json: gebruik history en live met lijsten van statistiek-ID’s');
}

for(const [k,id] of Object.entries(vehicle))if(typeof id!=='string'||(id&&!/^[a-z_]+\.[a-z0-9_]+$/.test(id)))throw Error(`Ongeldige voertuigentiteit: ${k}`);
// Leeg of 0 betekent "niet ingesteld"; er wordt geen waarde bedacht.
const optional=v=>{const n=Number(v);return v===undefined||v===null||v===''||!Number.isFinite(n)||n===0?null:n;};
// Jaarbudget: het maanddoel is een GEMIDDELDE. annual_budget_eur (bv. 2400) gaat voor; anders monthly_target_eur x 12.
const monthlyTarget=Number(options.monthly_target_eur||200),annual=optional(options.annual_budget_eur)??monthlyTarget*12;
const profile=options.seasonal_profile_json?JSON.parse(options.seasonal_profile_json):null;
if(profile!==null&&!(Array.isArray(profile)&&profile.length===12))throw Error('seasonal_profile_json moet een lijst van 12 getallen zijn (januari t/m december)');
const {validateUsage}=require('./runtime/beta/historical-usage.cjs');
// Historisch verbruik (referentie): leeg = niet ingesteld; ongeldige invoer stopt de app met een duidelijke melding.
let historicalUsage=null;if(options.historical_usage_json){let raw;try{raw=JSON.parse(options.historical_usage_json);}catch{throw Error('historical_usage_json: geen geldige JSON');}historicalUsage=validateUsage(raw);}
const userActuals=parse(options.known_monthly_costs_json,'known_monthly_costs_json','{}'),advances=parse(options.advance_payments_json,'advance_payments_json','{}');
// Contractjaar: de Zonneplan-kostensensoren gelden vanaf de contractstart (standaard 2026-11, zoals in de Energiehuis-kaart). Het budgetjaar volgt dat contractjaar, tenzij budget_year_follows_contract uit staat.
const contractStart=/^\d{4}-(0[1-9]|1[0-2])$/.test(String(options.contract_start_month??'2026-11'))?String(options.contract_start_month??'2026-11'):null;
if(options.contract_start_month&&!contractStart)throw Error('contract_start_month moet JJJJ-MM zijn (bijvoorbeeld 2026-11)');
const startMonth=options.budget_year_follows_contract!==false&&contractStart?Number(contractStart.slice(5)):(Number(options.budget_year_start_month)||1);
const config=validateConfig({homeAssistantUrl:options.home_assistant_url||'http://homeassistant:8123',stateFile:path.join(dataDir,'beta-agent-state.json'),statusPort:8100,statusHost:'0.0.0.0',statusAllowedPeer:'172.30.32.2',ingressPage:true,
  monthlyTargetEur:Number(options.monthly_target_eur||200),fixedMonthlyEur:Number(options.fixed_monthly_eur||0),fixedCostsIncludedInSensors:options.fixed_costs_included===true,
  fixedCostsKnown:options.fixed_costs_included===true||(typeof options.fixed_monthly_eur==='number'&&Number.isFinite(options.fixed_monthly_eur)),
  simulation:true,features:{analysis:true,chargingAdvice:false,ai:false,deviceControl:false},entities,vehicle,
  charging:{enabled:optional(options.charging_max_kw)!==null,maxChargeKw:optional(options.charging_max_kw),departureTime:options.departure_time||'07:00',exportValueEurKwh:optional(options.export_value_eur_kwh)},
  predictive:{importHistory:options.import_history!==false,manualNeededKwh:optional(options.manual_needed_kwh),targetPct:optional(options.target_pct),definitionsProven:options.definitions_proven===true,fieldsFromVehicleReport:options.fields_from_vehicle_report===true,intervalMinutes:optional(options.predictive_interval_minutes)||5,priceMaxAgeMinutes:optional(options.price_max_age_minutes)||120},
  historicalUsage,yearComparison:{waterSources,electricitySources},
  budget:{annualBudgetEur:annual,startMonth,contractStart,userProfile:profile,userActuals,advancesByMonth:advances,advanceMonthlyEur:optional(options.advance_monthly_eur)},
  historyBackfillDays:options.history_backfill_days??28,historyRetentionDays:400,approvalsUi:false});
const file=path.join(dataDir,'beta-runtime-config.json');
fs.writeFileSync(file,JSON.stringify(config),{mode:0o600});     // bevat geen token; het token gaat alleen via de omgeving naar het kindproces
const child=spawn(process.execPath,[path.join(__dirname,'runtime/beta/beta-run.cjs'),file],{env:{...process.env,HA_TOKEN:options.ha_token},stdio:'inherit'});
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>child.kill(s));
child.on('exit',code=>{process.exitCode=code||0;});
