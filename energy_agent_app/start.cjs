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
const config=validateConfig({homeAssistantUrl:options.home_assistant_url||'http://homeassistant:8123',stateFile:path.join(dataDir,'agent-state.json'),statusPort:8099,statusHost:'0.0.0.0',statusAllowedPeer:'172.30.32.2',ingressPage:true,monthlyTargetEur:Number(options.monthly_target_eur||250),simulation:true,features:{analysis:true,chargingAdvice:false,ai:false,deviceControl:false},entities});
const file=path.join(dataDir,'runtime-config.json');
fs.writeFileSync(file,JSON.stringify(config),{mode:0o600});
const child=spawn(process.execPath,[path.join(__dirname,'runtime/run.cjs'),'start',file],{env:{...process.env,HA_TOKEN:options.ha_token},stdio:'inherit'});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal));
child.on('exit',(code)=>{process.exitCode=code||0;});
