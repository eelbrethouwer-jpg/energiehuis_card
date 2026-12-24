'use strict';
const innovation=require('./innovation.cjs'),product=require('./product.cjs'),engineering=require('./engineering.cjs'),construction=require('./construction.cjs'),family=require('./family.cjs');
const {energy,quality,pitmaster}=require('./adapters.cjs');
// De Orchestrator als taak: geeft het overzicht van de ketens, met dezelfde in- en uitvoer als de andere agents.
const orchestratorAgent=chain=>({id:'orchestrator',version:'0.1.0',run:()=>({chains:chain.overview()})});
const allAgents=(chain,{trust}={})=>[energy,quality,pitmaster,innovation,product.create(trust),engineering.create(trust),construction,family,orchestratorAgent(chain)];
module.exports={allAgents};
