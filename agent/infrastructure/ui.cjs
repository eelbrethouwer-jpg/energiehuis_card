'use strict';
// Pagina van de agent. Alle gegevens gaan via textContent; geen HTML uit data. Metingen, voorspellingen en adviezen staan in aparte vakken.
const style=`
:root{--bg:#061520;--card:#0e2734;--line:#1f4b58;--text:#eaf7f5;--muted:#93bdb8;--good:#5fe0ad;--warn:#ffcf73;--bad:#ff8d80}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.45 system-ui,-apple-system,sans-serif}
main{max-width:1080px;margin:auto;padding:16px 14px calc(32px + env(safe-area-inset-bottom));display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}
@media(min-width:760px){main{grid-template-columns:repeat(2,minmax(0,1fr));padding:24px}.wide{grid-column:1/-1}}
h1{font-size:1.35rem;margin:0}h2{font-size:1rem;margin:0 0 10px}header p{margin:4px 0 0}
section{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:16px;min-width:0}
small,.muted{color:var(--muted);font-size:.85rem}.good{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}
ul{list-style:none;margin:0;padding:0}li{border-top:1px solid var(--line);padding:10px 0;overflow-wrap:anywhere}li:first-child{border-top:0;padding-top:0}
.row{display:flex;justify-content:space-between;gap:12px}.row b{font-variant-numeric:tabular-nums;text-align:right}
summary span:first-child{white-space:nowrap;font-weight:600}.row b{white-space:nowrap}details summary{cursor:pointer;min-height:44px;display:flex;align-items:center;gap:8px}details p,details ol{margin:4px 0 8px}ol{padding-left:20px}`;
function client(){
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;},add=(n,...c)=>{n.append(...c.filter(Boolean));return n;};
  const num=(v,d=1)=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString('nl-NL',{maximumFractionDigits:d}):'—',when=s=>s?new Date(s).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'—';
  const VERDICT={ok:['Alles in orde','good'],attention:['Aandacht nodig','warn'],action:['Actie nodig','bad'],unknown:['Onbekend','warn']},FIT={yes:['Ja','good'],tight:['Krap','warn'],no:['Nee','bad'],unknown:['Onbekend','muted']},SEV={critical:['Dringend','bad'],warning:['Let op','warn'],tip:['Tip','muted']},LEVEL={ok:'',warning:'warn',critical:'bad',unknown:'muted'},STATE={running:'aan',stopped:'uit',online:'online',offline:'offline'};
  const card=(title,wide,...c)=>add(el('section',null,wide?'wide':''),el('h2',title),...c),row=(label,value,cls,note)=>{const li=el('li');add(li,add(el('div',null,'row'),el('span',label),el('b',value,cls)),note?el('small',note):null);return li;},ul=(items,empty)=>add(el('ul'),...(items.length?items:[el('li',empty,'muted')]));
  const fit=(label,f)=>f?row(label,...FIT[f.verdict],f.reason):null;
  function render(view){
    const main=document.querySelector('main'),r=view.latest,open=new Set([...document.querySelectorAll('details[open]')].map(d=>d.dataset.id));
    if(!r){main.replaceChildren(card('Infrastructure Agent',true,el('p',view.error?'Nog geen gegevens: '+view.error.message:'De eerste analyse loopt…','muted')));return;}
    const age=Date.now()-Date.parse(r.asOf),old=age>20*60000,head=el('header',null,'wide');
    add(head,el('h1',old?'Gegevens zijn verouderd':VERDICT[r.verdict][0],old?'warn':VERDICT[r.verdict][1]),el('p',`Laatste analyse ${when(r.asOf)}. ${r.autonomy}`,'muted'),view.error?el('p','Laatste poging mislukt: '+view.error.message,'bad'):null);
    const advice=r.advice.map(a=>{const d=el('details');d.dataset.id=a.id;d.open=open.has(a.id);add(d,add(el('summary'),el('span',SEV[a.severity][0],SEV[a.severity][1]),el('span',a.title)),el('p',a.why.join(' ')),el('b','Voorbereid voorstel'),add(el('ol'),...a.proposal.steps.map(s=>el('li',s))),el('p','Effect: '+a.proposal.effect),el('p','Risico: '+a.proposal.risk),el('p','Terugdraaien: '+a.proposal.undo),el('small',a.proposal.approval+' Gezien sinds '+when(a.since)+'.'));return add(el('li'),d);});
    const c=r.capacity,ev=c.evening,kind=f=>f.quality==='stale'?'verouderd':f.quality==='unknown'?'onbekend':'';
    const facts=r.facts.filter(f=>!f.id.startsWith('vm-')).map(f=>row(f.label,f.value===null?'—':typeof f.value==='number'?`${num(f.value)} ${f.unit}`:STATE[f.value]||String(f.value),LEVEL[f.level],kind(f)));
    const vms=r.guests.map(g=>row(g.label,g.running===null?'onbekend':g.running?'aan':'uit',g.running===null?'muted':g.running?'good':g.expected==='on'?'bad':'muted',g.running?`Processor ${num(g.cpu)} % · geheugen ${num(g.memory)} % (met cache) van ${num(g.memoryTotalMib/1024)} GB · schijf ${num(g.disk)} %`:g.expected==='off'?'Hoort uit te staan':null));
    const e=r.energy,euro=v=>v==null?'—':v.toLocaleString('nl-NL',{style:'currency',currency:'EUR'}),cost=p=>(p.eur==null?'Prijs onbekend':euro(p.eur)+' stroomkosten')+(p.coverage<.95?` · nog niet compleet: ${num(p.coverage*100,0)} % van de uren`:''),use=(t,m)=>m.available?[row(t+' nu',num(m.nowW)+' W',null,m.nowW==null?(m.meter?.quality==='stale'?'De meter meldt niet meer; laatste melding '+when(m.meter.at):m.meter?.quality==='unknown'?'De meter is niet bereikbaar':'Geen verse meting'):null),row(t+' vandaag',num(m.today.kwh,2)+' kWh',null,cost(m.today)),row(t+' deze maand',num(m.month.kwh)+' kWh',null,cost(m.month))]:[row(t,'niet beschikbaar','muted',m.reason)];
    main.replaceChildren(head,card('Advies en voorbereide voorstellen',true,ul(advice,'Geen adviezen.')),
      card('Is er ruimte voor werk?',false,ul([fit('Nieuwe cloudopdracht nu',c.now.cloudBuild),fit('Codex-review nu',c.now.review),fit(`Extra VM van ${num(c.now.extraVm.assumedMib/1024)} GB nu`,c.now.extraVm),fit(`Avondrun ${ev.start}: bouwen`,ev.cloudBuild),fit(`Avondrun ${ev.start}: review`,ev.review)].filter(Boolean)),el('small',ev.note+(ev.backupNote?' '+ev.backupNote:'')+' Dit is advies; het houdt niets tegen.')),
      card('Voorspeld',false,ul(r.predictions.map(p=>{const li=el('li');return add(li,el('div',p.label),el('small',p.available?`${p.text} Gebaseerd op ${p.basedOn}.`:'Nog niet beschikbaar: '+p.reason));}),'Nog geen voorspellingen.')),
      card('Gemeten: server',false,ul(facts)),card('Gemeten: VM’s',false,ul(vms)),
      card('Stroomverbruik',true,ul([...use('Gemeten',e.measured),...use('Geschat',e.estimated),row('Verband belasting en vermogen',e.relation.available?`${num(e.relation.idleW)} W + ${num(e.relation.wattPerPercent,2)} W per %`:'niet beschikbaar',null,e.relation.available?`Uit ${e.relation.hours} gemeten uren`:e.relation.reason),row('Aandeel AI-platform (geschat)',e.aiShare.available?`${num(e.aiShare.nowW)} W · ${num(e.aiShare.percent,0)} %`:'niet beschikbaar',null,e.aiShare.available?e.aiShare.method:e.aiShare.reason),row('Stroom per uur review, hooguit',e.orders.reviewHourMaxEur==null?'onbekend':euro(e.orders.reviewHourMaxEur),null,e.orders.note),row('Cloudbouw','geen verbruik hier',null,e.orders.cloudBuildNote)])),
      add(el('p',null,'muted wide'),`Proxmox ${r.version_proxmox||'onbekend'} · agent ${r.version} · historie ${num(r.history.hours/24,0)} dagen${r.history.error?' · historie niet leesbaar: '+r.history.error:''}`));
  }
  const load=()=>fetch('./status',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json();}).then(render).catch(e=>{if(!document.querySelector('header'))render({latest:null,error:{message:e.message}});});
  load();setInterval(load,60000);
}
const page=`<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Infrastructure Agent</title><style>${style}</style></head><body><main></main><script>(${client})();</script></body></html>`;
module.exports={page};
