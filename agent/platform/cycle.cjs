'use strict';
// Eén verbetercyclus: agents verwerken wat er is aangeleverd en zetten voorstellen klaar tot aan het GO.
// Geen planner en geen uitvoering. Een mislukte agent houdt de andere niet tegen.
const {radarItems,pitmasterOutcomes,bottlenecks}=require('./feeds.cjs');
const {clean}=require('../product/report.cjs');
function runCycle({runtime,chain,registry,cycleId,now,inputs={},baseShaFor=null}){
  const results={},problems=[];
  const run=(agent,input)=>{
    let result;
    try{result=runtime.run({schema:'aio-task/1',id:`${cycleId}-${agent}`,agent,input,requestedBy:'cyclus'});}
    catch(e){result={status:'failed',error:String(e.message).slice(0,200),output:null};}
    if(result.status!=='done')problems.push({agent,status:result.status,error:result.error});
    return results[agent]=result;
  };
  const feed=(agent,make)=>{try{return run(agent,make());}catch(e){problems.push({agent,status:'blocked',error:String(e.message).slice(0,200)});return {output:null};}};
  const energy=inputs.energy?run('energy',inputs.energy):null;
  const quality=inputs.quality?run('quality',inputs.quality):null;
  const pitmaster=inputs.pitmaster?feed('pitmaster',()=>({dishes:inputs.pitmaster.dishes||[],outcomes:inputs.pitmaster.state?pitmasterOutcomes(inputs.pitmaster.state):[]})):null;
  if(inputs.family)run('family',inputs.family);
  const needs=bottlenecks({quality:quality?.output,qualityProject:inputs.qualityProject,energy:energy?.output,pitmaster:pitmaster?.output});
  const known=Object.values(runtime.load().memory.product?.backlog||{}).map(i=>i.key);
  const ideas=inputs.radar?feed('innovation',()=>({items:radarItems(inputs.radar,inputs.radarMeta,{now}),projects:registry.projects.map(p=>({id:p.id,label:p.label,onHold:p.onHold})),bottlenecks:needs,known})):null;
  const backlog=run('product',{proposals:ideas?.output?.proposals||[],entries:inputs.entries||[],decisions:inputs.decisions||[]});
  const attempt=(who,fn)=>{try{fn();return true;}catch(e){problems.push({agent:who,status:'blocked',error:String(e.message).slice(0,200)});return false;}};
  // Besluiten werken ook door in de keten, in de volgorde waarin ze zijn genomen.
  for(const d of [...(inputs.decisions||[])].sort((a,b)=>Date.parse(a?.at)-Date.parse(b?.at)))if(chain.has(d?.itemId,'backlog'))attempt('orchestrator',()=>chain.decide(d.itemId,d));
  // Nieuwe backlog-items worden een keten die op het GO wacht; hoogstens vijf per cyclus. Een half
  // aangelegde keten (onderbroken cyclus) wordt afgemaakt.
  const fresh=(backlog.output?.backlog||[]).filter(i=>i.status==='voorstel'&&!chain.has(i.id,'backlog')).slice(0,5).filter(item=>attempt('orchestrator',()=>{
    const proposal=ideas?.output?.proposals.find(p=>p.key===item.key)||null;
    if(!chain.has(item.id,'idee'))chain.handoff(item.id,'idee','innovation',{proposal,source:item.kind==='onderzoek'?'innovatie':'productrapport'});
    chain.handoff(item.id,'backlog','product',{item});
  }));
  // Na een GO maakt de Engineering Agent de werkorder, zodra de begin-commit van het project bekend is.
  const held=[];
  for(const c of chain.overview().filter(c=>c.next==='werkorder'&&c.item&&!c.goExpired)){
    try{
      const go=chain.load().chains[c.id].handoffs.find(h=>h.step==='go').payload;
      const project=registry.projects.find(p=>p.id===c.item.project);
      const baseSha=baseShaFor&&project?baseShaFor(project):null;
      const work=runtime.run({schema:'aio-task/1',id:`${cycleId}-wo-${c.id}`,agent:'engineering',requestedBy:'cyclus',input:{action:'werkorder',item:c.item,go,baseSha,registry}});
      if(work.status!=='done')throw Error(work.error);
      chain.handoff(c.id,'werkorder','engineering',work.output);
    }catch(e){held.push({id:c.id,title:c.item.title,reason:String(e.message).slice(0,200)});}
  }
  const brief=i=>({id:i.id,project:i.project,title:i.title,priority:i.priority,why:i.why});
  const waiting=chain.overview().filter(c=>(c.next==='go'||c.goExpired)&&c.item).map(c=>brief(c.item)).sort((a,b)=>b.priority-a.priority);
  return {cycleId,at:new Date(now).toISOString(),problems,bottlenecks:needs,newForDecision:fresh.map(brief),waitingForGo:waiting,waitingForWorkOrder:held,
    attention:pitmaster?.output?.attention||[],signals:results.family?.output?.signals.length??null,
    readyForBuilder:chain.outbox().map(o=>({chainId:o.chainId,id:o.id,repo:o.repo}))};
}
// Overzicht voor de eigenaar. Titels komen uit externe bronnen en worden opnieuw onschadelijk gemaakt.
function report(c){
  const list=(rows,fn)=>rows.length?rows.map(fn):['- geen'];
  return [`# Verbetercyclus ${c.at.slice(0,10)}`,'','## Wacht op jouw GO',...list(c.waitingForGo,i=>`- ${c.newForDecision.some(n=>n.id===i.id)?'nieuw · ':''}${clean(i.project,30)}: ${clean(i.title,100)} (${i.id})`),
    '','## Klaar voor de bouwer',...list(c.readyForBuilder,o=>`- ${o.id} → ${o.repo} (opdracht in opdrachten/${o.id}.md)`),
    ...(c.waitingForWorkOrder.length?['','## GO gegeven, nog geen werkorder',...list(c.waitingForWorkOrder,w=>`- ${clean(w.title,100)}: ${clean(w.reason,150)}`)]:[]),
    '','## Niet gelukt',...list(c.problems,p=>`- ${p.agent}: ${p.status}, ${clean(p.error,150)}`),
    '','## Knelpunten',...list(c.bottlenecks,b=>`- ${b.project}: ${b.why}`),
    '','## Let op',...list(c.attention,a=>`- ${clean(a.name,60)}: ${clean(a.text,200)}`),...(c.signals?[`- ${c.signals} signaal/signalen van de Family Agent`]:[]),''].join('\n');
}
module.exports={runCycle,report};
