'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {validateConfig}=require('./runtime/lib.cjs');
const dataDir=process.env.EH_APP_DATA_DIR||'/data';
const options=JSON.parse(fs.readFileSync(process.env.EH_APP_OPTIONS||path.join(dataDir,'options.json'),'utf8'));
if(!options.ha_token||typeof options.ha_token!=='string')throw Error('Configureer eerst een Home Assistant toegangstoken in de app opties');
let entities;
try{entities=JSON.parse(options.entities_json||'{}');}catch{throw Error('entities_json moet geldige JSON zijn');}
if(!entities||typeof entities!=='object'||Array.isArray(entities))throw Error('entities_json moet een object zijn');
// Leeg of 0 betekent "niet ingesteld"; er wordt geen waarde bedacht.
function optional(value){const n=Number(value);return value===undefined||value===null||value===''||!Number.isFinite(n)||n===0?null:n;}
const config=validateConfig({homeAssistantUrl:options.home_assistant_url||'http://homeassistant:8123',stateFile:path.join(dataDir,'agent-state.json'),statusPort:8099,statusHost:'0.0.0.0',statusAllowedPeer:'172.30.32.2',ingressPage:true,monthlyTargetEur:Number(options.monthly_target_eur||200),fixedMonthlyEur:Number(options.fixed_monthly_eur||0),fixedCostsIncludedInSensors:options.fixed_costs_included===true,fixedCostsKnown:options.fixed_costs_included===true||(typeof options.fixed_monthly_eur==='number'&&Number.isFinite(options.fixed_monthly_eur)),
  simulation:true,features:{analysis:true,chargingAdvice:false,ai:false,deviceControl:false},entities,
  charging:{enabled:optional(options.charging_max_kw)!==null,maxChargeKw:optional(options.charging_max_kw),departureTime:options.departure_time||'07:00',exportValueEurKwh:optional(options.export_value_eur_kwh)},
  historyBackfillDays:options.history_backfill_days??10,approvalsUi:options.approvals_ui===true});
const file=path.join(dataDir,'runtime-config.json');
fs.writeFileSync(file,JSON.stringify(config),{mode:0o600});
const child=spawn(process.execPath,[path.join(__dirname,'runtime/run.cjs'),'start',file],{env:{...process.env,HA_TOKEN:options.ha_token},stdio:'inherit'});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
child.on('exit',(code)=>{process.exitCode=code||0;});

// Optional local bridge for the HA card. No token is written to /share.
if(options.publish_card_snapshot===true){
  const {writeSnapshot}=require('./export.cjs');
  const publish=()=>{try{writeSnapshot(config.stateFile,'/share/energiehuis_energy_agent/status.json');}catch{console.error('Energy Agent: lokale kaartstatus nog niet beschikbaar');}};
  publish();
  const timer=setInterval(publish,30000);
  child.on('exit',()=>clearInterval(timer));
}
