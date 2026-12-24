'use strict';
// Integratiecontract voor de cockpit (aio-cockpit/1): alleen-lezen momentopname. De cockpit toont dit;
// een besluit in de cockpit gaat terug als GO of terugkoppeling en start nooit een release.
const {AGENTS}=require('../core/policy.cjs');
function snapshot({runtime,chain,maturity=null,registry,now,commit=null,maxAgeMinutes=60}){
  const agents=Object.keys(AGENTS).map(id=>{
    const m=maturity?.find(x=>x.agent===id)||null,registered=runtime.agents.get(id);
    return {agentId:id,version:registered?.version||null,level:AGENTS[id].level,registered:Boolean(registered),run:runtime.status(id),
      maturity:m&&{percent:m.percent,localPercent:m.localPercent,achievedLevelInOperation:m.achievedLevelInOperation,open:m.open},
      release:{state:'niet-gereviewd',reviewedSha:null}};
  });
  const chains=chain.overview();
  return {schema:'aio-cockpit/1',generatedAt:new Date(now).toISOString(),staleAfter:new Date(now+maxAgeMinutes*60000).toISOString(),commit,agents,
    projects:registry.projects.map(p=>({id:p.id,label:p.label,repo:p.repo,active:p.active,onHold:p.onHold,blocked:p.onHold?'on hold':!p.repo?'geen repository':!p.test.length?'geen testcommando':!p.active?'route niet geaccepteerd':null})),
    chains,decisionsNeeded:chains.filter(c=>c.needsOwner).map(c=>({chain:c.id,step:c.next}))};
}
module.exports={snapshot};
