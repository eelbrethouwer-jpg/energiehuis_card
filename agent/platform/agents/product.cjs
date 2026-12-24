'use strict';
// Product Agent (niveau 4), platformkant: maakt van voorstellen en van de bestaande productrapportage
// (agent/product) een geordende backlog. Niets wordt zonder GO van de eigenaar uitgevoerd.
const {clean,actionsFor}=require('../../product/report.cjs');
const {fingerprint}=require('../contract.cjs');
const {verifyStatement,NO_TRUST}=require('../trust.cjs');
const {scope}=require('../go.cjs');
// Besluiten van de eigenaar over een backlog-item. Een afgewezen of afgerond item komt niet terug.
const CHOICES=Object.freeze({afgewezen:'afgewezen',uitgesteld:'uitgesteld',afgerond:'afgerond',open:'voorstel'});
function applyDecisions(backlog,decisions,trust){
  let refused=0;
  for(const d of [...decisions].sort((a,b)=>Date.parse(a?.at)-Date.parse(b?.at))){
    const item=backlog[d?.itemId];
    const ok=item&&CHOICES[d.choice]&&Number.isFinite(Date.parse(d.at))&&verifyStatement(d,{type:'besluit',role:'eigenaar'},trust).ok&&d.fingerprint===fingerprint(scope(item));
    // Een ouder besluit, opnieuw aangeboden, draait een nieuwer niet terug.
    if(!ok){refused++;continue;}
    if(item.decidedAt&&Date.parse(d.at)<=Date.parse(item.decidedAt))continue;
    item.status=CHOICES[d.choice];item.decidedAt=d.at;
  }
  return refused;
}
const WEIGHT={unreachable:90,review:70,stale_status:40,no_status:30,stale_pulls:20};
function run({proposals=[],entries=[],decisions=[]},{memory,now},trust){
  const backlog=memory.backlog||={},feedback=memory.feedback||{};
  const add=item=>{
    const id='bl-'+fingerprint({project:item.project,key:item.key});
    if(feedback[id]==='rejected')return;
    // De inhoud van een bestaand item verandert niet: GO en besluiten gelden voor wat de eigenaar zag.
    backlog[id]||={id,...item,status:'voorstel',createdAt:new Date(now).toISOString()};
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
  const refusedDecisions=applyDecisions(backlog,decisions,trust);
  const items=Object.values(backlog).filter(x=>feedback[x.id]!=='rejected'&&!['afgewezen','afgerond'].includes(x.status))
    .sort((a,b)=>(a.status==='uitgesteld')-(b.status==='uitgesteld')||b.priority-a.priority||a.id.localeCompare(b.id));
  return {backlog:items,refusedDecisions};
}
const create=(trust=NO_TRUST)=>({id:'product',version:'0.3.0',run:(input,context)=>run(input,context,trust)});
module.exports={...create(),create};
