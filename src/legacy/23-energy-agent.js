// Energy Agent: read-only view over the separate local runtime. Never assumes that a frontend is a running agent.
function ehAgMoney(n){return Number.isFinite(n)?'€ '+ehFmt(n,2):'—';}
function ehAgTime(s){const t=Date.parse(s||'');return Number.isFinite(t)?new Date(t).toLocaleString('nl-NL',{dateStyle:'short',timeStyle:'short'}):'—';}

// --- AI Advies (v1.46): belangrijkste advies, uitleg, historie en status. Alles komt uit data.view van de agent; er wordt niets verzonnen.
const EHAG_STATE={live:'Actief',stale:'Geen recente heartbeat',error:'Fout',unavailable:'Niet verbonden'};
function ehAgConfidence(c){return c?c.level==='hoog'?'hoog':c.level==='matig'?'matig':c.level==='laag'?'laag':'onbekend':'onbekend';}
function ehAgQualityHtml(view){
 const dq=view?.dataQuality;if(!dq)return '';
 if(dq.overall==='unknown')return '<p class="ehag-note">Gegevens: nog geen analyse beschikbaar. '+ehEsc(dq.reason||'')+'</p>';
 const parts=[];
 if(dq.missing?.length)parts.push('Ontbreekt: '+dq.missing.map(ehEsc).join(', '));
 if(dq.stale?.length)parts.push('Verouderd: '+dq.stale.map(ehEsc).join(', '));
 if(dq.priceFreshness==='unverified')parts.push('Actualiteit prijsverwachting niet aantoonbaar');
 return '<p class="ehag-note'+(parts.length?' ehag-warn':'')+'">'+(parts.length?ehEsc(parts.join(' · ')):'Alle gebruikte bronnen zijn actueel gemeten.')+(Number.isFinite(dq.analysisAgeMinutes)?' Laatste analyse '+dq.analysisAgeMinutes+' min geleden.':'')+'</p>';
}
function ehAgTopHtml(view){
 const t=view?.top;
 if(!t)return '<div class="ehag-top"><span class="ehag-kicker">BELANGRIJKSTE ADVIES</span><p class="ehag-note">Er is nu geen actueel advies. De agent adviseert alleen op basis van betrouwbare gegevens; ontbreken die, dan blijft dit leeg.</p>'+ehAgQualityHtml(view)+'</div>';
 const calc=t.calculation;
 return '<div class="ehag-top"><span class="ehag-kicker">BELANGRIJKSTE ADVIES · '+ehEsc(t.kindLabel)+'</span><h3>'+ehEsc(t.title)+'</h3>'+
  '<p><strong>Waarom:</strong> '+ehEsc(t.reason)+'</p><p><strong>Wat kun je doen:</strong> '+ehEsc(t.action)+'</p>'+
  (t.savingBasis==='simulation'&&Number.isFinite(t.savingEur)?'<p class="ehag-save"><strong>Mogelijke besparing: '+ehAgMoney(t.savingEur)+'</strong> <em>simulatie, geen gerealiseerde besparing</em></p>':'<p class="ehag-note">Besparing: nog niet berekend.</p>')+
  (calc?'<details class="ehag-calc"><summary>Berekening</summary><p>'+ehEsc(calc.text)+'</p>'+(Array.isArray(calc.blocks)&&calc.blocks.length?'<ul>'+calc.blocks.map(b=>'<li>'+ehAgTime(b.start)+' – '+ehAgTime(b.end)+(Number.isFinite(b.kwh)?' · '+ehFmt(b.kwh,1)+' kWh':'')+(Number.isFinite(b.costEur)?' · '+ehAgMoney(b.costEur):'')+'</li>').join('')+'</ul>':'')+'</details>':'')+
  '<p class="ehag-conf"><strong>Betrouwbaarheid: '+ehEsc(ehAgConfidence(t.confidence))+'</strong>'+(t.confidence?.why?.length?' — '+t.confidence.why.map(ehEsc).join('; '):'')+'</p>'+
  '<small>Geldig tot '+ehAgTime(t.expiresAt)+'</small>'+ehAgQualityHtml(view)+'</div>';
}
function ehAgHistoryHtml(card){
 const view=card._ehAgData?.view;
 if(!view)return '<section class="ehag"><p class="ehag-note">'+(card._ehAgError?'Agent niet bereikbaar; geen historie beschikbaar.':'Nog geen gegevens van de agent geladen.')+'</p></section>';
 const f=card._ehAgHistFilter||'all',sum=view.historySummary||{};
 const state=x=>x.superseded?'superseded':x.expired?'expired':'active';
 const all=view.history||[],rows=all.filter(x=>f==='all'||state(x)===f).slice(0,60);
 const chip=(id,label,n)=>'<button type="button" class="ehag-chip'+(f===id?' on':'')+'" data-ehag-filter="'+id+'" aria-pressed="'+(f===id)+'">'+label+(Number.isFinite(n)?' ('+n+')':'')+'</button>';
 const label={active:'actueel',expired:'verlopen',superseded:'vervangen'};
 const list=rows.map(x=>'<li><time>'+ehAgTime(x.createdAt)+'</time><details><summary><strong>'+ehEsc(x.kindLabel)+'</strong> · '+ehEsc(x.title)+' <em>'+label[state(x)]+(x.savingBasis==='simulation'&&Number.isFinite(x.savingEur)?' · geschat '+ehAgMoney(x.savingEur)+' (simulatie)':'')+'</em></summary><p>'+ehEsc(x.reason||'Geen toelichting opgeslagen.')+'</p><small>Geldig tot '+ehAgTime(x.expiresAt)+(x.powerSource==='observed'?' · waargenomen laadvermogen':x.powerSource==='configured'?' · bovengrens laadvermogen':'')+'</small></details></li>').join('');
 return '<section class="ehag" aria-label="Advieshistorie"><div class="ehag-lead"><div><span class="ehag-kicker">ADVIESHISTORIE</span><h2>Eerdere adviezen</h2><p>Bedragen zijn geschatte besparingen (simulaties). Een gerealiseerde besparing is pas aangetoond na een gemeten uitkomst en betrouwbare vergelijking.</p></div></div>'+
  '<div class="ehag-chips" role="group" aria-label="Filter">'+chip('all','Alles',all.length)+chip('active','Actueel',sum.active)+chip('expired','Verlopen',sum.expired)+chip('superseded','Vervangen',sum.superseded)+'</div>'+
  (list?'<ol class="ehag-activities">'+list+'</ol>':'<p class="ehag-note">Geen adviezen in deze selectie.</p>')+'</section>';
}
function ehAgStatusHtml(card){
 const view=card._ehAgData?.view,a=view?.agent;
 const state=card._ehAgError?'unavailable':a?.state||'unavailable';
 return '<section class="ehag" aria-label="Agentstatus"><div class="ehag-lead"><div><span class="ehag-kicker">AGENTSTATUS</span><h2>'+ehEsc(EHAG_STATE[state]||'Onbekend')+'</h2><p>De agent draait los van dit dashboard. Staat dit niet op Actief, dan zijn de adviezen mogelijk verouderd.</p></div><span class="ehag-status '+(state==='live'?'live':'')+'">'+ehEsc(EHAG_STATE[state]||'Onbekend')+'</span></div>'+
  (view?'<div class="ehag-grid"><div><small>Laatste succesvolle analyse</small><strong>'+ehAgTime(a?.lastAnalysis)+'</strong></div><div><small>Heartbeat</small><strong>'+ehAgTime(a?.heartbeat)+'</strong></div></div><h3 class="ehag-section">Gegevensbronnen</h3><ul class="ehag-sources">'+(view.dataQuality?.sources||[]).map(x=>'<li><span>'+ehEsc(x.label)+'</span><em class="'+(x.quality==='measured'?'ok':'bad')+'">'+ehEsc(x.quality==='measured'?'actueel':x.quality==='stale'?'verouderd':'ontbreekt')+'</em></li>').join('')+'</ul>'+ehAgQualityHtml(view):'<p class="ehag-note">'+(card._ehAgError?'Agent niet bereikbaar ('+ehEsc(card._ehAgError)+').':'Nog geen gegevens van de agent geladen.')+'</p>')+'</section>';
}
// Compacte weergave op het hoofdscherm. Alleen als de agent bereikbaar is geweest; nooit een verzonnen advies.
function ehAgHomeHtml(card){
 const view=card._ehAgData?.view;if(!view||card._ehAgError)return '';
 const t=view.top,state=view.agent?.state;
 const dim=state!=='live';
 return '<section class="ehag-home'+(dim?' dim':'')+'" aria-label="AI Advies"><div><span class="ehag-kicker">AI ADVIES'+(card._ehAgData?.demo===true?' · TESTDATA':'')+'</span>'+
  (t?'<strong>'+ehEsc(t.title)+'</strong><p>'+ehEsc(String(t.reason).slice(0,140))+(String(t.reason).length>140?'…':'')+'</p>'+(t.savingBasis==='simulation'&&Number.isFinite(t.savingEur)?'<em>Simulatie: '+ehAgMoney(t.savingEur)+'</em>':''):'<strong>Geen actueel advies</strong>')+
  (dim?'<small class="ehag-warn">Geen recente analyse: advies kan verouderd zijn.</small>':'')+'</div><button type="button" data-ehag-open="1">Bekijk</button></section>';
}

function ehAgBudgetHtml(view){
 const b=view?.budget;if(!b||b.status==='onbekend'&&!b.note)return '';
 const label={op_koers:'Op koers',let_op:'Let op',overschreden:'Overschreden',onvolledig:'Onvolledig',onbekend:'Onbekend'}[b.status]||'Onbekend';
 const pct=Number.isFinite(b.fraction)?Math.min(100,Math.round(b.fraction*100)):null;
 const f=b.forecast;
 return '<div class="ehag-budget"><span class="ehag-kicker">MAANDBUDGET</span><h3>'+ehEsc(label)+(Number.isFinite(b.knownEur)&&Number.isFinite(b.targetEur)?' · '+ehAgMoney(b.knownEur)+' van '+ehAgMoney(b.targetEur):'')+'</h3>'+
  (pct===null?'':'<div class="ehag-bar" role="img" aria-label="'+pct+' procent van het maanddoel"><i style="width:'+pct+'%"></i></div>')+
  (f?'<p>'+(f.kind==='indicatief'?'Prognose (indicatief): ':'Ondergrens prognose: ')+ehAgMoney(f.eur)+(f.rangeEur?' (bandbreedte '+ehAgMoney(f.rangeEur[0])+' – '+ehAgMoney(f.rangeEur[1])+')':'')+'</p>'+(f.note?'<p class="ehag-warn">'+ehEsc(f.note)+'</p>':''):'<p class="ehag-note">Geen maandprognose: er ontbreken gegevens of historie.</p>')+
  (b.note?'<p class="ehag-warn">'+ehEsc(b.note)+'</p>':'')+'</div>';
}
function ehAgSavingsHtml(view){
 const s=view?.potentialSavings;if(!s)return '';
 return '<div class="ehag-savings2"><span class="ehag-kicker">BESPARING</span><div class="ehag-grid"><div><small>Mogelijk (simulatie)</small><strong>'+(Number.isFinite(s.possibleEur)?ehAgMoney(s.possibleEur):'—')+'</strong><em>Alleen het beste laadplan; geen som</em></div><div><small>Gerealiseerd (geschat)</small><strong>'+(s.realised?ehAgMoney(s.realised.eur):'—')+'</strong><em>'+(s.realised?ehEsc(s.realised.basis):'Pas na gemeten uitkomst')+'</em></div></div>'+
  ((s.items||[]).some(i=>!i.counted)?'<p class="ehag-note">'+ehEsc(s.rule)+'</p>':'')+'</div>';
}
function ehAgHtml(card){
 const data=card._ehAgData,agent=data?.agent,latest=data?.latest,advice=Array.isArray(data?.advice)?data.advice:[],activities=Array.isArray(data?.activities)?data.activities:[];
 const demo=data?.demo===true;
 const live=agent?.live===true&&Date.now()-Date.parse(agent.heartbeat)<180000;
 const status=live?'Actief':card._ehAgError?'Niet bereikbaar':agent?.status==='error'?'Fout':'Niet verbonden';
 const summary=data?.savings||{};
 const measured=latest?.costs?.electricityMonth;
 const complete=latest?.costs?.complete===true;
 const rows=advice.slice(-5).reverse().map(x=>'<article class="ehag-advice"><span class="ehag-pill">'+ehEsc(x.kind==='charge_advice'?'Laadadvies · simulatie':x.kind==='charge_timing'?'Laadadvies · prijscheck':'Kostenadvies')+'</span><h3>'+ehEsc(x.title||'Advies')+'</h3><p>'+ehEsc(x.reason||'')+'</p><p>'+ehEsc(x.action||'')+'</p><small>Mogelijke besparing: '+(x.savingBasis==='simulation'?ehAgMoney(x.estimatedSavingEur)+' · simulatie':'nog niet berekend')+' · geldig tot '+ehAgTime(x.expiresAt)+'</small></article>').join('');
 return '<section class="ehag" aria-label="Energy Agent">'+
  '<div class="ehag-lead"><div><span class="ehag-kicker">ENERGIEHUIS · AGENT'+(demo?' · TESTDATA':'')+'</span><h2>Rust in je energie</h2><p>Zelfstandige analyse en advies. Autoladen wordt niet aangestuurd.</p></div><span class="ehag-status '+(live?'live':'')+'">'+ehEsc(status)+'</span></div>'+
  (live?'':'<p class="ehag-note">Deze kaart kan de lokale Windows-agent op een iPhone niet bereiken. Installeer de Energiehuis Energy Agent-app in Home Assistant en open daarna Energy Agent via de Home Assistant-zijbalk. Daar zie je de live status en adviezen via een afgeschermde verbinding.</p>')+
  (data?.view?ehAgTopHtml(data.view)+ehAgBudgetHtml(data.view)+ehAgSavingsHtml(data.view):'')+
  '<div class="ehag-grid"><div><small>Laatste analyse</small><strong>'+ehAgTime(agent?.lastAnalysis)+'</strong></div><div><small>Heartbeat</small><strong>'+ehAgTime(agent?.heartbeat)+'</strong></div><div><small>Stroomkosten deze maand</small><strong>'+ehAgMoney(measured)+'</strong><em>'+ (complete?'Totaal inclusief gas beschikbaar':'Gas en vaste kosten kunnen ontbreken') +'</em></div><div><small>Doel per maand</small><strong>'+ehAgMoney(latest?.costs?.targetEur)+'</strong></div></div>'+
  '<div class="ehag-savings"><span class="ehag-kicker">BESPARING DOOR ADVIES</span><div class="ehag-grid"><div><small>Laatste mogelijke besparing</small><strong>'+ehAgMoney(summary.latestSimulatedOpportunityEur)+'</strong><em>Simulatie, geen gerealiseerde besparing</em></div><div><small>Aangetoonde besparing</small><strong>—</strong><em>Pas na gemeten uitkomst en betrouwbare vergelijking</em></div></div></div>'+
  '<h3 class="ehag-section">Adviezen</h3>'+(rows||'<p class="ehag-note">Nog geen advies. De agent wacht op voldoende betrouwbare gegevens.</p>')+
  '<h3 class="ehag-section">Activiteiten en waarschuwingen</h3>'+(activities.length?'<ol class="ehag-activities">'+activities.slice(-5).reverse().map(x=>'<li><time>'+ehAgTime(x.at)+'</time><span>'+ehEsc(x.kind||'Observatie')+(x.source?' · '+ehEsc(x.source):'')+'</span></li>').join('')+'</ol>':'<p class="ehag-note">Geen recente waarschuwingen opgeslagen.</p>')+
  '<p class="ehag-foot">Alle bedragen uit adviezen zijn scenario’s. De agent kan je auto niet starten of stoppen.</p></section>';
}
function ehAgCss(){return '/* EHAG AGENT */ .ehag-budget,.ehag-savings2{border:1px solid #78cdb047;background:#0e2733;border-radius:18px;padding:15px}.ehag-budget h3{margin:6px 0}.ehag-bar{height:10px;border-radius:99px;background:#1b3b4a;overflow:hidden;margin:8px 0}.ehag-bar i{display:block;height:100%;background:#69dcad}.ehag-chips{display:flex;flex-wrap:wrap;gap:8px}.ehag-chip{min-height:44px;padding:0 14px;border-radius:999px;border:1px solid #69dcad66;background:#0f2a35;color:#eaf8f5;font-weight:650}.ehag-chip.on{background:#145c45;border-color:#69dcad}.ehag-activities details summary{cursor:pointer;min-height:44px;display:flex;align-items:center;flex-wrap:wrap;gap:6px}.ehag-top{border:1px solid #69dcad66;background:linear-gradient(145deg,#12403f,#0a2a31);border-radius:18px;padding:17px}.ehag-top h3{margin:6px 0}.ehag-top p{margin:6px 0;color:#d3e6e8;line-height:1.5}.ehag-save em,.ehag-home em{color:#9cc9d1;font-style:normal;font-size:12px}.ehag-warn{color:#ffd68a}.ehag-calc{margin:6px 0;color:#bad3d8}.ehag-calc summary{cursor:pointer;min-height:44px;display:flex;align-items:center}.ehag-sources{list-style:none;margin:0;padding:0;display:grid;gap:6px}.ehag-sources li{display:flex;justify-content:space-between;gap:10px;background:#102b39;border-radius:12px;padding:10px 13px}.ehag-sources em{font-style:normal;font-weight:700}.ehag-sources em.ok{color:#69dcad}.ehag-sources em.bad{color:#ffd68a}.ehag-home{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:0 0 12px;padding:14px 16px;border:1px solid #69dcad66;background:linear-gradient(145deg,#12403f,#0a2a31);border-radius:18px;color:#eaf8f5;min-width:0}.ehag-home.dim{opacity:.8;border-color:#ffd68a66}.ehag-home>div{min-width:0}.ehag-home strong{display:block;margin:3px 0}.ehag-home p{margin:2px 0;color:#bad3d8;font-size:13px;overflow-wrap:anywhere}.ehag-home button{min-height:44px;min-width:76px;border-radius:12px;border:1px solid #69dcad;background:#145c45;color:#eafff6;font-weight:700}.ehag{display:grid;gap:12px;color:#eaf8f5;padding-bottom:90px}.ehag-lead,.ehag-savings,.ehag-advice{border:1px solid #78cdb047;background:linear-gradient(145deg,#102c37,#0a1e2b);border-radius:18px;padding:17px}.ehag-lead{display:flex;justify-content:space-between;align-items:start;gap:16px}.ehag-lead h2{margin:4px 0 7px;font-size:23px}.ehag-lead p,.ehag-advice p{margin:5px 0;color:#bad3d8;line-height:1.5}.ehag-kicker{font-size:10px;letter-spacing:.14em;color:#69dcad;font-weight:800}.ehag-status,.ehag-pill{border-radius:999px;padding:6px 10px;background:#40505a;color:#ecf3f5;font-size:11px;font-weight:750;white-space:nowrap}.ehag-status.live{background:#145c45;color:#d8fff1}.ehag-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.ehag-grid>div{background:#102b39;border:1px solid #9ed5cf2c;border-radius:13px;padding:13px;min-width:0}.ehag-grid small,.ehag-grid em{display:block;color:#a8c9cd;font-size:11px;font-style:normal}.ehag-grid strong{display:block;font-size:18px;margin:6px 0;overflow-wrap:anywhere}.ehag-section{font-size:15px;margin:9px 0 0}.ehag-advice h3{margin:9px 0;font-size:15px}.ehag-advice small,.ehag-foot,.ehag-note{color:#bed3d9;font-size:12px;line-height:1.5}.ehag-note{border-left:3px solid #e8ba70;padding:10px;background:#8b6b2323}.ehag-foot{margin:3px 0 0}.ehag-activities{list-style:none;padding:0;margin:0;display:grid;gap:7px}.ehag-activities li{display:flex;gap:10px;justify-content:space-between;border:1px solid #9ed5cf2c;background:#102b39;border-radius:10px;padding:10px;font-size:12px}.ehag-activities time{color:#a8c9cd;white-space:nowrap}@media(max-width:390px){.ehag-lead{flex-direction:column}.ehag-grid strong{font-size:15px}}';}
(function ehAgInstall(){
 const P=EnergiehuisCard.prototype,previous=P._render;
 // Gegevensbron: bij voorkeur de geauthenticeerde Home Assistant-route (hass.callApi voegt de HA-inlog toe; de browser praat nooit rechtstreeks met de agent).
 // `agent_status_url` blijft bestaan voor lokale ontwikkeling/Ingress. Na een fout wacht de kaart 5 minuten (geen aanvraag bij elke weergave).
 function ehAgFromAdvice(d){
  const v=d&&d.view,a=v&&v.agent;if(!v||v.schema!==1)throw Error('Onbekend adviesformaat');
  return {demo:d.demo===true,view:v,agent:{status:a.state==='live'?'active':a.state,live:a.state==='live',heartbeat:a.heartbeat,lastAnalysis:a.lastAnalysis},latest:{costs:d.costs||null},savings:d.savings||{},advice:[],activities:[]};
 }
 P._ehAgLoad=function(){
  const wait=this._ehAgError?300000:30000;
  if(this._ehAgFetching||Date.now()-(this._ehAgFetchedAt||0)<wait)return;
  this._ehAgFetching=true;
  const done=()=>{this._ehAgFetchedAt=Date.now();this._ehAgFetching=false;this._schedule();if(!this._ehAgTimer)this._ehAgTimer=setTimeout(()=>{this._ehAgTimer=null;if(this.isConnected&&(this._ehNvCur?.tab==='agent'||this._view==='overview'))this._ehAgLoad();},(this._ehAgError?300000:30000)+1000);};
  const url=this.config?.agent_status_url;
  if(!url&&this._hass&&typeof this._hass.callApi==='function'){
   Promise.resolve(this._hass.callApi('GET',this.config?.agent_advice_route||'energiehuis_energy_agent/advice')).then(d=>{this._ehAgData=ehAgFromAdvice(d);this._ehAgError=null;}).catch(e=>{this._ehAgError=String(e?.message||e?.body?.message||'niet bereikbaar');this._ehAgData=null;}).finally(done);
   return;
  }
  fetch(url||'http://127.0.0.1:8765/status',{method:'GET',cache:'no-store'}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json();}).then(data=>{this._ehAgData=data;this._ehAgError=null;}).catch(e=>{this._ehAgError=String(e.message||e);this._ehAgData=null;}).finally(done);
 };
 P._render=function(){
  previous.call(this);
  const root=this.shadowRoot,style=root?.querySelector?.('style');
  if(style&&!style.textContent.includes('/* EHAG AGENT */'))style.textContent+='\n'+ehAgCss();
  if(!this._ehAgHomeEvents&&root){this._ehAgHomeEvents=true;root.addEventListener('click',e=>{if(e.target?.closest?.('[data-ehag-open]')){e.preventDefault();this._ehNvGo?.('agent','insights');}const f=e.target?.closest?.('[data-ehag-filter]');if(f){e.preventDefault();this._ehAgHistFilter=f.dataset.ehagFilter;this._ehNvGo?.('agent','history');}});}
  // Hoofdscherm: alleen als de statusadres is ingesteld of de agent eerder bereikbaar was (anders geen mislukte aanvraag bij elke weergave).
  if(this._view==='overview'&&this.config&&(this.config.agent_status_url||this._ehAgData||(this.config.agent_advice!==false&&this._hass&&typeof this._hass.callApi==='function'))){
   this._ehAgLoad?.();
   const metrics=root?.querySelector?.('.body .metrics'),html=ehAgHomeHtml(this);
   if(metrics&&html&&!root.querySelector('.ehag-home'))metrics.insertAdjacentHTML('beforebegin',html);
   if(!this._ehAgHomeEvents&&root){this._ehAgHomeEvents=true;root.addEventListener('click',e=>{if(e.target?.closest?.('[data-ehag-open]')){e.preventDefault();this._ehNvGo?.('agent','insights');}const f=e.target?.closest?.('[data-ehag-filter]');if(f){e.preventDefault();this._ehAgHistFilter=f.dataset.ehagFilter;this._ehNvGo?.('agent','history');}});}
  }
 };
 const previousDisconnect=P.disconnectedCallback;
 P.disconnectedCallback=function(){if(this._ehAgTimer)clearTimeout(this._ehAgTimer);this._ehAgTimer=null;previousDisconnect?.call(this);};
})();
