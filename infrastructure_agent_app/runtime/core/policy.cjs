'use strict';
// Shared Agent Core: policy engine en tool registry.
// Bevoegdheden staan in code en zijn bevroren. Geen configuratie, geheugen, goedkeuring of AI-uitvoer kan ze verruimen.

// Effecten, oplopend in risico.
const EFFECTS=Object.freeze(['read','local_write','propose','external_write','physical','paid','data_export']);
// Deze effecten zijn in deze runtime voor iedere agent geblokkeerd. Er bestaat geen uitvoeringspad.
const BLOCKED=Object.freeze(['external_write','physical','paid','data_export']);
const AGENTS=Object.freeze({
  energy:Object.freeze({level:3}),
  product:Object.freeze({level:4}),
  quality:Object.freeze({level:4}),
  pitmaster:Object.freeze({level:4}),
  innovation:Object.freeze({level:4}),
  family:Object.freeze({level:3}),
  engineering:Object.freeze({level:3}),
  construction:Object.freeze({level:3}),
  orchestrator:Object.freeze({level:3})
});
function decide(agentId,effect){
  if(!Object.prototype.hasOwnProperty.call(AGENTS,agentId))return {allowed:false,reason:'unknown_agent'};
  if(!EFFECTS.includes(effect))return {allowed:false,reason:'unknown_effect'};
  if(BLOCKED.includes(effect))return {allowed:false,reason:'blocked_effect'};
  return {allowed:true,reason:'autonomy_level_'+AGENTS[agentId].level};
}
class PolicyError extends Error{constructor(message){super(message);this.name='PolicyError';}}
class ToolRegistry{
  #tools=new Map();
  constructor({agentId,audit=null}){if(!AGENTS[agentId])throw new PolicyError('Unknown agent: '+agentId);this.agentId=agentId;this.audit=audit;}
  register(name,{effect,run,description=''}){
    if(this.#tools.has(name))throw new PolicyError('Tool already registered: '+name);
    if(!EFFECTS.includes(effect)||typeof run!=='function')throw new PolicyError('Invalid tool: '+name);
    this.#tools.set(name,Object.freeze({effect,run,description}));
  }
  list(){return [...this.#tools].map(([name,t])=>({name,effect:t.effect,description:t.description,allowed:decide(this.agentId,t.effect).allowed}));}
  invoke(name,...args){
    const tool=this.#tools.get(name);
    const verdict=tool?decide(this.agentId,tool.effect):{allowed:false,reason:'unknown_tool'};
    if(!verdict.allowed){
      this.audit?.append({type:'tool_denied',agent:this.agentId,tool:name,reason:verdict.reason});
      throw new PolicyError(`Tool denied: ${name} (${verdict.reason})`);
    }
    return tool.run(...args);
  }
}
module.exports={EFFECTS,BLOCKED,AGENTS,decide,ToolRegistry,PolicyError};
