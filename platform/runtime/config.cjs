'use strict';
// Configuratievalidatie per agent: schema-gevalideerd, versiebeheerd (vorige versies blijven), geen secrets in het document.
const SECRET=/token|secret|password|passwd|api[_-]?key|credential/i;
function validateConfig(schema,value){
  const errors=[],out={};
  if(!value||typeof value!=='object'||Array.isArray(value))return {ok:false,errors:['configuratie is geen object']};
  for(const k of Object.keys(value)){
    if(SECRET.test(k))errors.push(`${k}: geheimen horen in de secretstore, niet in de configuratie`);
    if(!(k in schema))errors.push(`${k}: onbekende instelling`);
  }
  for(const [k,rule] of Object.entries(schema)){
    const v=value[k]===undefined?rule.default:value[k];
    if(v===undefined){if(rule.required)errors.push(`${k}: verplicht`);continue;}
    if(rule.type==='integer'&&!(Number.isInteger(v)&&v>=(rule.min??-Infinity)&&v<=(rule.max??Infinity)))errors.push(`${k}: geheel getal ${rule.min??''}..${rule.max??''}`);
    else if(rule.type==='boolean'&&typeof v!=='boolean')errors.push(`${k}: waar/onwaar`);
    else if(rule.type==='string'&&(typeof v!=='string'||v.length>(rule.maxLength??200)))errors.push(`${k}: tekst`);
    else if(rule.type==='enum'&&!rule.values.includes(v))errors.push(`${k}: een van ${rule.values.join(', ')}`);
    out[k]=v;
  }
  return {ok:errors.length===0,errors,config:errors.length?null:out};
}
class ConfigStore{
  constructor(){this.versions=new Map();}
  set(agentId,schema,value,{by='eigenaar',at=Date.now()}={}){
    const r=validateConfig(schema,value);if(!r.ok)return r;
    const list=this.versions.get(agentId)||[];list.push({version:list.length+1,config:r.config,by,at});this.versions.set(agentId,list.slice(-20));return {...r,version:list.at(-1).version};
  }
  current(agentId){return (this.versions.get(agentId)||[]).at(-1)||null;}
  history(agentId){return this.versions.get(agentId)||[];}
}
module.exports={validateConfig,ConfigStore};
