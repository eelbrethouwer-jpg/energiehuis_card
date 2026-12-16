'use strict';
// Agent Control Center (RC1): alleen DOM via textContent (geen innerHTML met gegevens). Toont NOOIT testdata als echte
// productiestatus: elke bron met source=fixture krijgt een zichtbaar label.
(()=>{
  const $=s=>document.querySelector(s);
  const h=(tag,attrs={},...kids)=>{const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs)){if(k==='class')e.className=v;else if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else if(v!==false&&v!==null&&v!==undefined)e.setAttribute(k,v===true?'':v);}for(const kid of kids.flat())if(kid!==null&&kid!==undefined&&kid!==false)e.append(kid.nodeType?kid:document.createTextNode(String(kid)));return e;};
  const LABELS={online:'Online',offline:'Offline',paused:'Gepauzeerd',blocked:'Geblokkeerd',awaiting_review:'Wacht op review',awaiting_consent:'Wacht op toestemming',awaiting_field_validation:'Wacht op praktijkvalidatie'};
  const TABS=[['#/','⌂','Overzicht'],['#/goedkeuring','✓','Goedkeuren'],['#/activiteit','◷','Activiteit'],['#/fouten','⚠','Fouten'],['#/meer','⋯','Meer']];
  const MORE=[['#/planning','Planning'],['#/versies','Versies'],['#/backups','Back-ups'],['#/ai','AI-gebruik'],['#/systeem','Systeemgezondheid']];
  let csrf=null;   // synchronizer-token per sessie, opgehaald bij het laden (niet uit een cookie)
  let sys=null;
  const api=async(path,opts={})=>{if(opts.method&&opts.method!=='GET'&&!csrf)csrf=(await api('session')).csrf;const r=await fetch('/api/v1/'+path,{credentials:'same-origin',...opts,headers:{...(opts.body?{'content-type':'application/json'}:{}),...(opts.method&&opts.method!=='GET'?{'x-csrf':csrf}:{})}});const body=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(body.message||('Fout '+r.status)),{status:r.status});return body;};
  const chip=state=>h('span',{class:'chip s-'+state,'data-state':state},LABELS[state]||state);
  const when=iso=>{if(!iso)return 'nooit';const t=Date.parse(iso);if(!Number.isFinite(t))return 'onbekend';const m=Math.round((Date.now()-t)/60000);return m<1?'zojuist':m<60?m+' min geleden':m<1440?Math.round(m/60)+' uur geleden':Math.round(m/1440)+' dagen geleden';};
  const fixtureTag=src=>src==='fixture'?h('span',{class:'fix'},'Voorbeeldgegevens (testdata)'):null;
  const setBanner=()=>{
    const b=$('#banner'),bron=$('#bron');b.hidden=true;bron.hidden=true;
    if(!sys)return;
    if(sys.dataSource==='fixture'){bron.hidden=false;bron.textContent='TESTDATA';b.hidden=false;b.className='banner';b.textContent='Dit zijn voorbeeldgegevens uit een lokale test. Het is geen echte productiestatus.';}
    if(sys.quarantined){b.hidden=false;b.className='banner bad';b.textContent='Platform in quarantaine: er start geen enkele agent totdat de eigenaar bevestigt welk platform gezaghebbend is.';}
  };
  function nav(){const cur=location.hash||'#/';const n=$('#nav');n.replaceChildren(...TABS.map(([href,icon,label])=>h('a',{href,'aria-current':(cur===href||(href==='#/meer'&&MORE.some(m=>m[0]===cur)))?'page':false},h('b',{'aria-hidden':'true'},icon),label)));}
  const view=(...kids)=>{const a=$('#app');a.replaceChildren(...kids.flat());};
  async function overview(){
    const d=await api('agents');sys=d.system;setBanner();
    const counts=Object.entries(sys.states).map(([s,n])=>h('span',{class:'chip s-'+s},n+' '+LABELS[s]));
    view(h('h2',{},'Agentoverzicht'),h('div',{class:'row'},counts),h('div',{class:'grid mt'},d.agents.map(a=>h('article',{class:'card','data-agent':a.agentId},
      h('div',{class:'row'},h('h3',{},h('a',{href:'#/agent/'+a.agentId},a.name)),chip(a.state)),
      h('dl',{class:'kv'},h('dt',{},'Versie'),h('dd',{},a.version+' · niveau '+a.level+' (beoogd)'),h('dt',{},'Laatste analyse'),h('dd',{},when(a.lastAnalysis)),h('dt',{},'Volgende'),h('dd',{},a.state==='online'?'over ±'+Math.round(a.schedule.intervalSec/60)+' min':'—')),
      a.blockedReason?h('p',{class:'muted'},'Reden: '+a.blockedReason):null,fixtureTag(a.source)))));
  }
  async function detail(id){
    const a=await api('agents/'+encodeURIComponent(id));
    const act=(name,label,cls)=>h('button',{class:cls||'',onclick:async()=>{
      if(!confirmed(label))return;
      try{await api('agents/'+encodeURIComponent(id)+'/'+name,{method:'POST',body:'{}'});detail(id);}catch(e){view(h('p',{class:'banner bad'},e.message));}}},label);
    const confirmed=label=>window.confirm(label+' — bevestig deze actie. (Productie: herbevestiging met passkey/Face ID.)');
    view(h('p',{},h('a',{href:'#/'},'← Terug')),h('div',{class:'row'},h('h2',{class:'m0'},a.name),chip(a.state)),fixtureTag(a.source),
      h('dl',{class:'kv'},h('dt',{},'Draait?'),h('dd',{},a.state==='online'?'Ja':a.state==='paused'?'Nee, gepauzeerd':'Nee ('+LABELS[a.state]+')'),
        h('dt',{},'Gezondheid'),h('dd',{},a.health.state+' · laatste succes '+when(a.health.lastSuccess)),h('dt',{},'Versie'),h('dd',{},a.version+' · kern '+a.coreVersion),
        h('dt',{},'Eigenaar'),h('dd',{},a.owner?a.owner.owner+' (epoch '+a.owner.epoch+')':'nog niet geclaimd'),
        h('dt',{},'Gates'),h('dd',{},'review: '+a.gates.review+' · toestemming: '+a.gates.consent+' · praktijkvalidatie: '+a.gates.fieldValidation),
        h('dt',{},'Ontbrekende gegevens'),h('dd',{},a.missing.length?a.missing.join(', '):'geen gemeld'),
        h('dt',{},'Adviezen'),h('dd',{},a.advice.length?a.advice.length+' voorstel(len)':'geen'),h('dt',{},'Besparingen'),h('dd',{},'verwacht: nog niet berekend · vastgesteld: nog niet bewezen')),
      a.blockedReason?h('p',{class:'banner bad'},a.blockedReason):null,
      h('div',{class:'actions'},a.state==='paused'?act('resume','Hervatten','primary'):act('pause','Pauzeren'),act('start','Starten','primary'),act('stop','Stoppen','danger')),
      h('p',{class:'muted'},'Wijzigingen worden gelogd. In productie vraagt elke actie een verse passkey-bevestiging.'));
  }
  async function list(path,title,render,empty){
    const d=await api(path);view(h('h2',{},title),fixtureTag(d.source),d.items&&d.items.length?h('ul',{class:'list'},d.items.map(render)):h('p',{class:'muted'},empty||d.note||'Geen gegevens.'));
  }
  async function errors(){
    let logs=[],note=null;try{logs=(await api('logs')).logs.filter(l=>['warn','error'].includes(l.level));}catch(e){note=e.message;}
    const d=await api('agents');
    const probs=d.agents.filter(a=>['blocked','offline'].includes(a.state));
    view(h('h2',{},'Fouten en waarschuwingen'),note?h('p',{class:'muted'},note):null,probs.length?h('ul',{class:'list'},probs.map(a=>h('li',{},h('div',{class:'row'},h('b',{},a.name),chip(a.state)),h('div',{class:'muted'},a.blockedReason||'Geen hartslag')))):h('p',{class:'muted'},'Geen agents met problemen.'),
      h('h3',{},'Recente logregels'),logs.length?h('ul',{class:'list'},logs.slice(-20).reverse().map(l=>h('li',{},h('b',{},l.agent+' · '+l.level),h('div',{},l.message),h('div',{class:'muted'},when(l.at))))):h('p',{class:'muted'},'Geen waarschuwingen of fouten gelogd.'));
  }
  async function system(){
    const d=await api('health');sys=d;setBanner();
    view(h('h2',{},'Systeemgezondheid'),h('dl',{class:'kv'},h('dt',{},'Gegevensbron'),h('dd',{},d.dataSource==='fixture'?'Testdata (geen productie)':'Live'),h('dt',{},'Quarantaine'),h('dd',{},d.quarantined?'JA — geen agents gestart':'nee'),h('dt',{},'Agents'),h('dd',{},String(d.agents)),h('dt',{},'Bijgewerkt'),h('dd',{},when(d.at))),
      h('div',{class:'row'},Object.entries(d.states).map(([s,n])=>h('span',{class:'chip s-'+s},n+' '+LABELS[s]))));
  }
  const routes={
    '':overview,
    goedkeuring:()=>list('approvals','Goedkeuringscentrum',x=>h('li',{},h('div',{class:'row'},h('b',{},x.title),h('span',{class:'chip s-awaiting_consent'},x.status)),h('div',{class:'muted'},x.agent+' · '+x.note)),'Geen voorstellen die op goedkeuring wachten.'),
    activiteit:()=>list('activity','Activiteit en historie',x=>h('li',{},h('b',{},x.agent+': '+x.title),h('div',{class:'muted'},when(x.at))),'Nog geen activiteit.'),
    planning:()=>list('planning','Planning',x=>h('li',{},h('b',{},x.agent),h('div',{class:'muted'},'Volgende analyse: '+x.next+' · elke '+x.every)),'Geen planning.'),
    versies:()=>list('versions','Versies en updates',x=>h('li',{},h('div',{class:'row'},h('b',{},x.agent),h('span',{},x.version)),h('div',{class:'muted'},x.note)),'Geen versiegegevens.'),
    backups:()=>list('backups','Back-ups',x=>h('li',{},h('b',{},x.title),h('div',{class:'muted'},x.note)),'Nog geen back-ups.'),
    ai:()=>list('ai-usage','AI-gebruik',x=>h('li',{},h('b',{},x.title),h('div',{class:'muted'},x.note)),'AI staat uit: geen gebruik, geen kosten.'),
    fouten:errors,systeem:system,
    meer:()=>{view(h('h2',{},'Meer'),h('div',{class:'more'},MORE.map(([href,label])=>h('a',{href},label))));return Promise.resolve();}
  };
  async function route(){
    nav();const parts=(location.hash||'#/').replace(/^#\/?/,'').split('/');
    try{
      if(parts[0]==='agent'&&parts[1])await detail(parts[1].replace(/[^a-z0-9-]/g,''));
      else await (routes[parts[0]||'']||routes[''])();
      if(!sys){try{sys=await api('health');}catch{}setBanner();}
    }catch(e){view(h('p',{class:'banner bad'},e.status===401?'Niet aangemeld.':'Kan gegevens niet laden: '+e.message));}
  }
  addEventListener('hashchange',route);route();
  setInterval(()=>{if(!document.hidden&&!(location.hash||'').startsWith('#/agent/'))route();},30000);
})();
