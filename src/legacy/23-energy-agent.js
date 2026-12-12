// Energy Agent: read-only view over the separate local runtime. Never assumes that a frontend is a running agent.
function ehAgMoney(n){return Number.isFinite(n)?'€ '+ehFmt(n,2):'—';}
function ehAgTime(s){const t=Date.parse(s||'');return Number.isFinite(t)?new Date(t).toLocaleString('nl-NL',{dateStyle:'short',timeStyle:'short'}):'—';}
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
  '<div class="ehag-grid"><div><small>Laatste analyse</small><strong>'+ehAgTime(agent?.lastAnalysis)+'</strong></div><div><small>Heartbeat</small><strong>'+ehAgTime(agent?.heartbeat)+'</strong></div><div><small>Stroomkosten deze maand</small><strong>'+ehAgMoney(measured)+'</strong><em>'+ (complete?'Totaal inclusief gas beschikbaar':'Gas en vaste kosten kunnen ontbreken') +'</em></div><div><small>Doel per maand</small><strong>'+ehAgMoney(latest?.costs?.targetEur)+'</strong></div></div>'+
  '<div class="ehag-savings"><span class="ehag-kicker">BESPARING DOOR ADVIES</span><div class="ehag-grid"><div><small>Laatste mogelijke besparing</small><strong>'+ehAgMoney(summary.latestSimulatedOpportunityEur)+'</strong><em>Simulatie, geen gerealiseerde besparing</em></div><div><small>Aangetoonde besparing</small><strong>—</strong><em>Pas na gemeten uitkomst en betrouwbare vergelijking</em></div></div></div>'+
  '<h3 class="ehag-section">Adviezen</h3>'+(rows||'<p class="ehag-note">Nog geen advies. De agent wacht op voldoende betrouwbare gegevens.</p>')+
  '<h3 class="ehag-section">Activiteiten en waarschuwingen</h3>'+(activities.length?'<ol class="ehag-activities">'+activities.slice(-5).reverse().map(x=>'<li><time>'+ehAgTime(x.at)+'</time><span>'+ehEsc(x.kind||'Observatie')+(x.source?' · '+ehEsc(x.source):'')+'</span></li>').join('')+'</ol>':'<p class="ehag-note">Geen recente waarschuwingen opgeslagen.</p>')+
  '<p class="ehag-foot">Alle bedragen uit adviezen zijn scenario’s. De agent kan je auto niet starten of stoppen.</p></section>';
}
function ehAgCss(){return '/* EHAG AGENT */ .ehag{display:grid;gap:12px;color:#eaf8f5;padding-bottom:90px}.ehag-lead,.ehag-savings,.ehag-advice{border:1px solid #78cdb047;background:linear-gradient(145deg,#102c37,#0a1e2b);border-radius:18px;padding:17px}.ehag-lead{display:flex;justify-content:space-between;align-items:start;gap:16px}.ehag-lead h2{margin:4px 0 7px;font-size:23px}.ehag-lead p,.ehag-advice p{margin:5px 0;color:#bad3d8;line-height:1.5}.ehag-kicker{font-size:10px;letter-spacing:.14em;color:#69dcad;font-weight:800}.ehag-status,.ehag-pill{border-radius:999px;padding:6px 10px;background:#40505a;color:#ecf3f5;font-size:11px;font-weight:750;white-space:nowrap}.ehag-status.live{background:#145c45;color:#d8fff1}.ehag-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}.ehag-grid>div{background:#102b39;border:1px solid #9ed5cf2c;border-radius:13px;padding:13px;min-width:0}.ehag-grid small,.ehag-grid em{display:block;color:#a8c9cd;font-size:11px;font-style:normal}.ehag-grid strong{display:block;font-size:18px;margin:6px 0;overflow-wrap:anywhere}.ehag-section{font-size:15px;margin:9px 0 0}.ehag-advice h3{margin:9px 0;font-size:15px}.ehag-advice small,.ehag-foot,.ehag-note{color:#bed3d9;font-size:12px;line-height:1.5}.ehag-note{border-left:3px solid #e8ba70;padding:10px;background:#8b6b2323}.ehag-foot{margin:3px 0 0}.ehag-activities{list-style:none;padding:0;margin:0;display:grid;gap:7px}.ehag-activities li{display:flex;gap:10px;justify-content:space-between;border:1px solid #9ed5cf2c;background:#102b39;border-radius:10px;padding:10px;font-size:12px}.ehag-activities time{color:#a8c9cd;white-space:nowrap}@media(max-width:390px){.ehag-lead{flex-direction:column}.ehag-grid strong{font-size:15px}}';}
(function ehAgInstall(){
 const P=EnergiehuisCard.prototype,previous=P._render;
 P._ehAgLoad=function(){
  if(this._ehAgFetching||Date.now()-(this._ehAgFetchedAt||0)<30000)return;
  this._ehAgFetching=true;
  const url=this.config?.agent_status_url||'http://127.0.0.1:8765/status';
  fetch(url,{method:'GET',cache:'no-store'}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json();}).then(data=>{this._ehAgData=data;this._ehAgError=null;}).catch(e=>{this._ehAgError=String(e.message||e);this._ehAgData=null;}).finally(()=>{this._ehAgFetchedAt=Date.now();this._ehAgFetching=false;this._schedule();if(!this._ehAgTimer)this._ehAgTimer=setTimeout(()=>{this._ehAgTimer=null;if(this.isConnected&&this._ehNvCur?.tab==='agent')this._ehAgLoad();},31000);});
 };
 P._render=function(){previous.call(this);const style=this.shadowRoot?.querySelector?.('style');if(style&&!style.textContent.includes('/* EHAG AGENT */'))style.textContent+='\n'+ehAgCss();};
 const previousDisconnect=P.disconnectedCallback;
 P.disconnectedCallback=function(){if(this._ehAgTimer)clearTimeout(this._ehAgTimer);this._ehAgTimer=null;previousDisconnect?.call(this);};
})();
