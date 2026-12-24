'use strict';
// Product Agent (niveau 4), platformkant: maakt van voorstellen en van de bestaande productrapportage
// (agent/product) een geordende backlog. Niets wordt zonder GO van de eigenaar uitgevoerd.
const {clean,actionsFor}=require('../../product/report.cjs');
const {fingerprint}=require('../contract.cjs');
const WEIGHT={unreachable:90,review:70,stale_status:40,no_status:30,stale_pulls:20};
function run({proposals=[],entries=[]},{memory,now}){
  const backlog=memory.backlog||={},feedback=memory.feedback||{};
  const add=item=>{
    const id='bl-'+fingerprint({project:item.project,key:item.key});
    if(feedback[id]==='rejected')return;
    const old=backlog[id];
    backlog[id]={id,...item,status:old?.status||'voorstel',createdAt:old?.createdAt||new Date(now).toISOString()};
  };
  for(const p of proposals){
    if(!p?.key||!p.project||!p.source?.url)continue;
    add({key:p.key,project:p.project,kind:'onderzoek',title:'Beoordeel: '+clean(p.title,90),priority:Math.max(1,Math.min(100,p.total*8)),
      why:clean(p.assumption?.text,160),sources:[p.source.url],
      acceptance:['Bron gelezen en licentie gecontroleerd','Besluit toepassen of afwijzen is vastgelegd met reden','Geen code of afhankelijkheid overgenomen zonder apart GO']});
  }
  // Acties uit de bestaande Product Agent (GitHub-gegevens die hij al heeft opgehaald).
  for(const e of entries)for(const a of actionsFor(e,now))
    add({key:`repo:${e.name}:${a.kind}`,project:e.project||clean(e.name,80),kind:'onderhoud',title:clean(a.text,120),priority:WEIGHT[a.kind]||10,why:'Productrapportage',sources:[],
      acceptance:['Actie uitgevoerd of met reden afgewezen']});
  const items=Object.values(backlog).filter(x=>feedback[x.id]!=='rejected').sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id));
  return {backlog:items};
}
module.exports={id:'product',version:'0.2.0',run};
