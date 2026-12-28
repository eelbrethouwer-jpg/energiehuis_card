'use strict';
// Infrastructure Agent als Home Assistant-app: eigen /data, eigen poort, alleen via Ingress. Het token gaat alleen via de omgeving naar het kindproces.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {validateConfig}=require('./runtime/infrastructure/agent.cjs');
const dir=process.env.INFRA_DATA_DIR||'/data',o=JSON.parse(fs.readFileSync(path.join(dir,'options.json'),'utf8'));
if(!o.ha_token||typeof o.ha_token!=='string')throw Error('Vul eerst een Home Assistant-toegangstoken in bij de app-opties');
let vms;try{vms=JSON.parse(o.vms_json);}catch{throw Error('vms_json is geen geldige JSON');}
const raw={homeAssistantUrl:o.home_assistant_url,node:o.proxmox_node,vms,eveningStart:o.evening_start,backupMaxAgeHours:o.backup_max_age_hours,entities:{power:o.power_entity||'',energy:o.energy_entity||'',price:o.price_entity||''},idleW:o.estimated_idle_watt||null,maxW:o.estimated_max_watt||null,
  ignoredAdvice:String(o.ignored_advice||'').split(',').map(s=>s.trim()).filter(Boolean),stateFile:path.join(dir,'infrastructure-state.json'),statusFile:o.publish_status===false?null:process.env.INFRA_STATUS_FILE||'/share/infrastructure_agent/status.json',statusPort:Number(process.env.INFRA_STATUS_PORT??8101),statusHost:'0.0.0.0',statusAllowedPeer:'172.30.32.2'};
validateConfig(raw);
const file=path.join(dir,'infrastructure-config.json');fs.writeFileSync(file,JSON.stringify(raw),{mode:0o600});
const child=spawn(process.execPath,[path.join(__dirname,'runtime/infrastructure/run.cjs'),'start',file],{env:{...process.env,HA_TOKEN:o.ha_token},stdio:'inherit'});
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>child.kill(s));
child.on('exit',code=>{process.exitCode=code??1;});
