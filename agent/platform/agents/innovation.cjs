'use strict';
// Innovation Agent (niveau 4): beoordeelt al verzamelde bronitems (bv. de datatak van ai-ideeenradar).
// Haalt zelf niets op. Bronteksten zijn onvertrouwde gegevens en worden nooit als opdracht gelezen.
const {clean}=require('../../product/report.cjs');
const DAY=86400000;
const HTTPS=/^https:\/\/[^\s<>"]{3,400}$/;
const PERMISSIVE=/^(MIT|Apache-2\.0|BSD-[23]-Clause|MPL-2\.0|ISC|Unlicense|CC0-1\.0|0BSD)$/;
const clamp=n=>Math.max(0,Math.min(5,Math.round(n)));
function assess(item,match,project,now){
  const facts=item.facts||{},license=typeof facts.license==='string'?facts.license:null;
  // Code overnemen vraagt een bekende licentie; lezen van een artikel niet.
  const isCode=item.kind==='project';
  if(isCode&&(!license||license==='NOASSERTION'))return {skip:'geen_licentie'};
  if(facts.archived===true)return {skip:'gearchiveerd'};
  const date=item.published_at||item.updated_at;
  if(!Number.isFinite(Date.parse(date)))return {skip:'geen_datum'};
  const age=(now-Date.parse(item.updated_at||date))/DAY;
  const hits=String(match.evidence||'').split(':').pop().split(',').map(s=>s.trim()).filter(Boolean);
  const scores={
    value:{score:clamp(hits.length+((item.score?.total||0)>=50?2:1)),why:`${hits.length} trefwoord(en) van ${project.label}`},
    feasibility:{score:clamp(isCode?(age<60?4:2):2),why:isCode?`code beschikbaar, laatste activiteit ${Math.max(0,Math.floor(age))} dagen geleden`:'alleen beschrijving, nog geen code'},
    cost:{score:clamp(isCode?(PERMISSIVE.test(license)?1:3):1),why:isCode?`licentie ${clean(license,30)}`:'alleen leestijd'},
    risk:{score:clamp((isCode?2:1)+((facts.stars??100)<50?1:0)+(isCode&&!PERMISSIVE.test(license)?1:0)),why:isCode?'nieuwe afhankelijkheid; beheer en onderhoud nog niet beoordeeld':'bron niet geverifieerd'}
  };
  const total=scores.value.score*2+scores.feasibility.score-scores.cost.score-scores.risk.score;
  return {total,scores,license:license||'niet van toepassing (alleen lezen)'};
}
function run(input,{memory,now}){
  const {items,projects,maxProposals=5}=input;
  if(!Array.isArray(items)||!Array.isArray(projects))throw Error('items en projects zijn verplicht');
  const byId=new Map(projects.map(p=>[p.id,p]));
  const proposed=memory.proposed||={},feedback=memory.feedback||{};
  const skipped={},candidates=[];
  const count=k=>{skipped[k]=(skipped[k]||0)+1;};
  for(const item of items){
    if(!item||typeof item.id!=='string'||!HTTPS.test(item.url||'')){count('ongeldig');continue;}
    for(const match of item.relevant_for||[]){
      const project=byId.get(match.id);
      if(!project||project.onHold){count(project?'on_hold':'onbekend_project');continue;}
      const key=item.id+'>'+project.id;
      if(feedback[key]==='rejected'){count('afgewezen');continue;}
      if(proposed[key]){count('al_voorgesteld');continue;}
      const a=assess(item,match,project,now);
      if(a.skip){count(a.skip);continue;}
      // Eerder nuttig bevonden onderwerpen voor dit project wegen iets zwaarder.
      const boost=Object.entries(feedback).some(([k,v])=>v==='useful'&&k.endsWith('>'+project.id))?1:0;
      candidates.push({key,item,project,match,...a,total:a.total+boost});
    }
  }
  candidates.sort((a,b)=>b.total-a.total||a.key.localeCompare(b.key));
  const picked=[],perProject={},seenItem=new Set();
  for(const c of candidates){
    if(picked.length>=Math.min(5,maxProposals))break;
    if(seenItem.has(c.item.id)||(perProject[c.project.id]||0)>=2)continue;
    seenItem.add(c.item.id);perProject[c.project.id]=(perProject[c.project.id]||0)+1;picked.push(c);
  }
  const proposals=picked.map(c=>{
    proposed[c.key]=new Date(now).toISOString().slice(0,10);
    return {key:c.key,project:c.project.id,title:clean(c.item.title,100),
      source:{url:c.item.url,date:c.item.published_at||c.item.updated_at,license:c.license,summary:clean(c.item.summary,240),fetchedAt:c.item.sources?.[0]?.fetched_at||null},
      assumption:{text:`Mogelijk bruikbaar voor ${c.project.label}: ${clean(c.match.evidence,120)}`,certainty:'laag'},
      application:{firstStep:`Lees de bron en beoordeel of ${c.project.label} hier een knelpunt mee oplost; neem niets over zonder akkoord`,notDoing:'geen installatie, geen nieuwe afhankelijkheid',approval:'eigenaar'},
      scores:c.scores,total:c.total};
  });
  return {proposals,considered:items.length,skipped};
}
module.exports={id:'innovation',version:'0.1.0',run,assess};
