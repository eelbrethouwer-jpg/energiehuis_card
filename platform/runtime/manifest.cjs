'use strict';
// Agentmanifest: wat een agent is, mag en nodig heeft. Gevalideerd vóór registratie; onbekende velden worden geweigerd.
const {EFFECTS}=require('../../agent/core/policy.cjs');
const BLOCKED=['external_write','physical','paid','data_export'];
const ID=/^[a-z][a-z0-9-]{1,31}$/,SEMVER=/^\d+\.\d+\.\d+$/;
const KEYS=['id','name','version','coreVersion','level','effects','connectors','schedule','entry','configSchema','source','gates'];
const GATES=['review','consent','fieldValidation'];
function validateManifest(raw){
  const errors=[],m=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:null;
  if(!m)return {ok:false,errors:['manifest is geen object']};
  for(const k of Object.keys(m))if(!KEYS.includes(k))errors.push('onbekend veld: '+k);
  if(!ID.test(m.id||''))errors.push('id: kleine letters/cijfers/streepjes, 2-32 tekens');
  if(typeof m.name!=='string'||!m.name.trim()||m.name.length>60)errors.push('name ontbreekt of is te lang');
  if(!SEMVER.test(m.version||''))errors.push('version moet semver zijn (x.y.z)');
  if(!SEMVER.test(m.coreVersion||''))errors.push('coreVersion moet een exacte versie zijn (geen bereik)');
  if(![3,4].includes(m.level))errors.push('level moet 3 of 4 zijn (beoogd eindniveau, geen vrijgave)');
  if(!Array.isArray(m.effects)||!m.effects.every(e=>EFFECTS.includes(e)))errors.push('effects: onbekend effect');
  else if(m.effects.some(e=>BLOCKED.includes(e)))errors.push('effects: geblokkeerd effect ('+m.effects.filter(e=>BLOCKED.includes(e)).join(',')+')');
  else if(m.effects.includes('code_execution')&&m.id!=='quality')errors.push('code_execution is alleen voor quality');
  if(!Array.isArray(m.connectors)||!m.connectors.every(c=>/^[a-z][a-z0-9-]{1,31}$/.test(c)))errors.push('connectors: lijst met geldige ids');
  const s=m.schedule;
  if(!s||typeof s!=='object'||!Number.isInteger(s.intervalSec)||s.intervalSec<60||s.intervalSec>30*86400)errors.push('schedule.intervalSec: geheel getal 60..2592000');
  if(typeof m.entry!=='string'||!/^[A-Za-z0-9_./-]+$/.test(m.entry)||m.entry.includes('..')||m.entry.startsWith('/'))errors.push('entry: relatief pad zonder ..');
  if(m.source!==undefined&&!['fixture','live'].includes(m.source))errors.push('source: fixture of live');
  if(m.gates!==undefined&&!(m.gates&&typeof m.gates==='object'&&Object.keys(m.gates).every(k=>GATES.includes(k)&&['pending','passed','granted'].includes(m.gates[k]))))errors.push('gates: review/consent/fieldValidation met pending|passed|granted');
  return {ok:errors.length===0,errors,manifest:errors.length?null:{...m,source:m.source||'live',gatesDeclared:m.gates!==undefined,gates:{review:'pending',consent:'pending',fieldValidation:'pending',...(m.gates||{})}}};
}
module.exports={validateManifest,GATES};
