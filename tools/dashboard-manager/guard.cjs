'use strict';
// Validatie van een dashboardconfiguratie voor de BEPERKTE beheerder. Doel: alleen-lezen weergave. Wat niet expliciet is toegestaan, wordt geweigerd.
const crypto=require('node:crypto');
const MAX_BYTES=256*1024,MAX_VIEWS=20,MAX_DEPTH=8,MAX_CARDS=300;
// Kaarttypen die alleen weergeven. Onbekende of aangepaste (custom:) typen mogen niet: ze kunnen eigen acties of scripts meebrengen.
const CARD_TYPES=new Set(['markdown','entities','glance','history-graph','statistics-graph','statistic','gauge','sensor','tile','weather-forecast','vertical-stack','horizontal-stack','grid','conditional','entity','heading','map','logbook']);
const ROW_TYPES=new Set(['divider','section','simple-entity','attribute','text']);   // rijen binnen een entities-kaart (alleen weergave)
// Entiteitsdomeinen waarvan de kaart niets kan bedienen. Alles daarbuiten (switch, light, climate, cover, lock, input_*, button, script, automation, scene, number, select, ...) is geweigerd.
const READONLY_DOMAINS=new Set(['sensor','binary_sensor','weather','sun','person','zone','device_tracker','calendar','update','event']);
const ACTION_KEYS=['tap_action','hold_action','double_tap_action','icon_tap_action','subtitle_icon_tap_action'];
const ALLOWED_ACTIONS=new Set(['none','more-info','navigate']);
const FORBIDDEN_KEYS=new Set(['service','service_data','action_data','perform_action','target','data','script','shell_command']);
const ENTITY=/^[a-z_]+\.[a-z0-9_]+$/;
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const canonicalJson=v=>JSON.stringify(canonical(v),null,2);
const sha256=v=>crypto.createHash('sha256').update(canonicalJson(v)).digest('hex');
function collectEntities(node,out=new Set()){
  if(Array.isArray(node)){node.forEach(n=>collectEntities(n,out));return out;}
  if(!node||typeof node!=='object')return out;
  for(const [k,v] of Object.entries(node)){
    if((k==='entity'||k==='entity_id'||k==='camera_image')&&typeof v==='string')out.add(v);
    else if(k==='entities'&&Array.isArray(v))for(const e of v){if(typeof e==='string')out.add(e);else if(e&&typeof e==='object'&&typeof e.entity==='string')out.add(e.entity);else if(e&&typeof e==='object')collectEntities(e,out);}
    else collectEntities(v,out);
  }
  return out;
}
// Geeft {errors,warnings,entities,sha256,bytes}. `states` (optioneel): Set of lijst met bestaande entiteit-id's; ontbrekende entiteiten zijn waarschuwingen (apply weigert ze standaard).
function validate(config,{states=null}={}){
  const errors=[],warnings=[];let cards=0;
  if(!config||typeof config!=='object'||Array.isArray(config))return {errors:['configuratie moet een object zijn'],warnings,entities:[],sha256:null,bytes:0};
  const bytes=Buffer.byteLength(canonicalJson(config));if(bytes>MAX_BYTES)errors.push(`configuratie te groot (${bytes} bytes)`);
  const views=config.views;
  if(!Array.isArray(views)||!views.length)errors.push('views ontbreekt of is leeg');
  else if(views.length>MAX_VIEWS)errors.push(`te veel views (${views.length})`);
  const seenPaths=new Set();
  const walkAction=(card,path)=>{
    for(const key of ACTION_KEYS){const a=card[key];if(a===undefined)continue;
      const act=a&&typeof a==='object'?a.action:null;
      if(!ALLOWED_ACTIONS.has(act))errors.push(`${path}.${key}: actie ${JSON.stringify(act)} is niet toegestaan (alleen none, more-info, navigate)`);}
  };
  const walk=(node,path,depth)=>{
    if(depth>MAX_DEPTH){errors.push(`${path}: te diep genest`);return;}
    if(Array.isArray(node)){node.forEach((n,i)=>walk(n,`${path}[${i}]`,depth+1));return;}
    if(!node||typeof node!=='object')return;
    for(const k of Object.keys(node)){
      if(FORBIDDEN_KEYS.has(k))errors.push(`${path}.${k}: sleutel is niet toegestaan (geen servicecalls of scripts)`);
      if(typeof node[k]==='string'&&/\{\{|\{%/.test(node[k])&&!/^(content|title|subtitle|name|text)$/.test(k))warnings.push(`${path}.${k}: template buiten tekstvelden`);
    }
    if(typeof node.type==='string'){
      if(node.type.startsWith('custom:'))errors.push(`${path}: aangepaste kaart ${node.type} is niet toegestaan`);
      else if(!CARD_TYPES.has(node.type)&&!ROW_TYPES.has(node.type))errors.push(`${path}: kaarttype ${node.type} is niet toegestaan`);
      cards++;walkAction(node,path);
    }
    for(const [k,v] of Object.entries(node))walk(v,`${path}.${k}`,depth+1);
  };
  if(Array.isArray(views))views.forEach((v,i)=>{
    const p=`views[${i}]`;
    if(!v||typeof v!=='object'){errors.push(`${p}: ongeldig`);return;}
    if(v.path!==undefined){if(typeof v.path!=='string'||!/^[a-z0-9_-]{1,40}$/.test(v.path))errors.push(`${p}.path ongeldig`);else if(seenPaths.has(v.path))errors.push(`${p}.path dubbel: ${v.path}`);else seenPaths.add(v.path);}
    if(v.type&&v.type.startsWith('custom:'))errors.push(`${p}: aangepaste weergave ${v.type} niet toegestaan`);
    walkAction(v,p);
    for(const [k,val] of Object.entries(v)){if(k==='cards'||k==='sections'||k==='badges')walk(val,`${p}.${k}`,1);else if(FORBIDDEN_KEYS.has(k))errors.push(`${p}.${k}: sleutel is niet toegestaan`);}
  });
  if(cards>MAX_CARDS)errors.push(`te veel kaarten (${cards})`);
  const entities=[...collectEntities(config)].sort();
  for(const e of entities){
    if(!ENTITY.test(e)){errors.push(`ongeldige entiteit-id: ${JSON.stringify(e).slice(0,60)}`);continue;}
    const domain=e.split('.')[0];
    if(!READONLY_DOMAINS.has(domain))errors.push(`entiteit ${e}: domein ${domain} kan apparaten bedienen en is niet toegestaan`);
  }
  if(states){const have=states instanceof Set?states:new Set(states);for(const e of entities)if(ENTITY.test(e)&&!have.has(e))warnings.push(`entiteit ontbreekt in Home Assistant: ${e}`);}
  return {errors,warnings,entities,sha256:sha256(config),bytes};
}
module.exports={validate,canonicalJson,sha256,collectEntities,CARD_TYPES,READONLY_DOMAINS,ALLOWED_ACTIONS};
