'use strict';
// Mobiele Beta-pagina (Ingress, iPhone-first). Alle gegevens gaan via textContent; geen HTML uit data, geen externe bronnen.
const style=`
:root{--bg:#061520;--card:#0e2734;--line:#1f4b58;--text:#eaf7f5;--muted:#93bdb8;--good:#5fe0ad;--warn:#ffcf73;--bad:#ff8d80;--known:#5fe0ad;--fc:#7cc4ff}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(1200px 500px at 50% -200px,#10394a,var(--bg));color:var(--text);font:16px/1.45 system-ui,-apple-system,sans-serif;-webkit-text-size-adjust:100%}
main{max-width:1080px;margin:auto;padding:calc(12px + env(safe-area-inset-top)) 14px calc(32px + env(safe-area-inset-bottom));display:grid;gap:12px;grid-template-columns:1fr}
@media(min-width:760px){main{grid-template-columns:1fr 1fr;padding:24px}.wide{grid-column:1/-1}}
header{display:flex;justify-content:space-between;align-items:center;gap:8px}h1{font-size:1.35rem;margin:0}h2{font-size:.78rem;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);margin:0 0 10px;font-weight:600}
section{background:linear-gradient(180deg,#112e3c,var(--card));border:1px solid var(--line);border-radius:18px;padding:16px;min-width:0}
.pill{border-radius:99px;padding:5px 12px;font-size:.82rem;font-weight:700;border:1px solid var(--line);white-space:nowrap}
.beta{color:#ffb86b;border-color:#ffb86b}.good{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}.muted,small{color:var(--muted);font-size:.85rem}small{display:block;margin-top:4px}.row span{flex:0 1 46%}.row b{flex:1 1 50%}
.big{font-size:1.7rem;font-weight:750;line-height:1.15}.row{display:flex;justify-content:space-between;gap:10px;border-top:1px solid var(--line);padding:8px 0;overflow-wrap:anywhere}.row:first-of-type{border-top:0}
.row b{font-variant-numeric:tabular-nums;text-align:right}ul{list-style:none;margin:0;padding:0}li{border-top:1px solid var(--line);padding:9px 0;overflow-wrap:anywhere}li:first-child{border-top:0}
svg{width:100%;height:150px;display:block}.legend{display:flex;gap:14px;flex-wrap:wrap;margin-top:6px;font-size:.82rem}.legend i{display:inline-block;width:14px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
.mrow{display:grid;grid-template-columns:3.6em 1fr 1fr 1fr;white-space:nowrap;gap:6px;border-top:1px solid var(--line);padding:7px 0;font-variant-numeric:tabular-nums;font-size:.9rem}.mrow:first-child{border-top:0;font-size:.72rem;color:var(--muted);text-transform:uppercase}.mrow.cur{background:#12384a;border-radius:8px;padding-left:6px}.mrow span:not(:first-child){text-align:right}.k{background:var(--known)}.f{border:2px dashed var(--fc);background:transparent}p:empty{display:none}p{margin:6px 0}`;
function client(){
  const $=id=>document.getElementById(id),ok=Number.isFinite;
  const el=(t,x,c)=>{const n=document.createElement(t);if(x!=null)n.textContent=x;if(c)n.className=c;return n;};
  const euro=n=>ok(n)?new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format(n):'—';
  const eur3=n=>ok(n)?new Intl.NumberFormat('nl-NL',{minimumFractionDigits:3,maximumFractionDigits:3}).format(n):'—';
  const when=s=>s?new Date(s).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',weekday:'short',hour:'2-digit',minute:'2-digit'}):'—';
  const nice=s=>String(s==null?'':s).replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g,m=>when(m));
  const fill=(id,...nodes)=>$(id).replaceChildren(...nodes.filter(Boolean));
  const row=(a,b,cls)=>{const d=el('div',null,'row');d.append(el('span',a,'muted'),el('b',b,cls));return d;};
  const OUT={NOW_OR_KNOWN_WINDOW:['Laden op het beste bevestigde moment','good'],WAIT_AND_RECHECK:['Wachten kan voordeliger zijn: opnieuw beoordelen','warn'],UNCERTAIN:['Onvoldoende betrouwbare informatie','bad'],NO_CHARGE_NEEDED:['Geen laadbehoefte','good']};
  const LAB={measurement:'gemeten',estimate:'schatting',manual:'handmatig opgegeven',forecast:'verwachting',known:'bevestigd',missing:'ontbreekt',unverified:'niet geverifieerd'};
  const ST={current:'actueel',stale:'verouderd',unknown:'onbekend',unavailable:'niet beschikbaar',conflicting:'tegenstrijdig',unverifiable:'niet verifieerbaar'};
  const S='http://www.w3.org/2000/svg',svg=(t,a)=>{const n=document.createElementNS(S,t);for(const k in a)n.setAttribute(k,a[k]);return n;};
  function chart(prices){
    const known=(prices.knownHours||[]).map(h=>({t:Date.parse(h.start),p:h.priceEurKwh,k:true}));
    const fc=(prices.forecastHours||[]).map(h=>({t:Date.parse(h.start),p:h.priceEurKwh,lo:h.low,hi:h.high,k:false}));
    const rows=[...known,...fc].filter(r=>ok(r.t)).sort((a,b)=>a.t-b.t).slice(0,60);
    const box=$('chart');box.replaceChildren();
    if(!rows.length){box.append(el('p','Geen prijzen beschikbaar.','muted'));return;}
    const vals=rows.flatMap(r=>[r.p,r.lo,r.hi]).filter(ok),lo=Math.min(0,...vals),hi=Math.max(...vals),span=(hi-lo)||1,W=300,H=140,bw=W/rows.length,y=v=>H-8-(v-lo)/span*(H-20);
    const s=svg('svg',{viewBox:`0 0 ${W} ${H}`,preserveAspectRatio:'none',role:'img','aria-label':'Bevestigde en verwachte uurprijzen'});
    rows.forEach((r,i)=>{
      const x=i*bw+1,top=y(Math.max(r.p,0)),base=y(0),h=Math.max(1,Math.abs(base-y(r.p)));
      s.append(svg('rect',r.k?{x,y:r.p>=0?top:base,width:Math.max(1,bw-2),height:h,fill:'#5fe0ad',rx:1}:{x,y:r.p>=0?top:base,width:Math.max(1,bw-2),height:h,fill:'none',stroke:'#7cc4ff','stroke-width':1.4,'stroke-dasharray':'3 2',rx:1}));
      if(!r.k&&ok(r.lo)&&ok(r.hi))s.append(svg('line',{x1:x+bw/2-1,x2:x+bw/2-1,y1:y(r.lo),y2:y(r.hi),stroke:'#7cc4ff','stroke-width':1}));
    });
    box.append(s);
    const l=el('div',null,'legend');const a=el('span');a.append(el('i',null,'k'),document.createTextNode('bevestigd tarief'));const b=el('span');b.append(el('i',null,'f'),document.createTextNode('verwacht (streep = bandbreedte)'));l.append(a,b);box.append(l);
    box.append(el('small','Van '+when(new Date(rows[0].t).toISOString())+' tot '+when(new Date(rows.at(-1).t).toISOString())+' · hoogste '+eur3(hi)+' €/kWh · laagste '+eur3(lo)+' €/kWh'));
  }
  function render(b,st){
    const sn=b.snapshot;$('state').textContent='BETA · '+b.version+' · alleen lezen';
    if(!sn){fill('advice',el('p','Nog geen momentopname.','muted'));return;}
    const a=sn.advice,[label,cls]=OUT[a.outcome]||[a.outcome,'warn'];
    fill('advice',el('div',label,'big '+cls),el('p',nice(a.reason)),
      row('Laatste veilige laadstart',when(a.latestSafeStart)),row('Opnieuw beoordelen om',when(a.recheckAt)),
      row('Te laden (netenergie)',sn.neededEnergy.value!=null?sn.neededEnergy.value.toFixed(1).replace('.',',')+' kWh ('+(LAB[sn.neededEnergy.label]||sn.neededEnergy.label)+')':'ontbreekt: '+(sn.neededEnergy.reason||''),sn.neededEnergy.value!=null?'':'bad'),
      row('Beste bekende sessie',a.bestKnown?euro(a.bestKnown.costEur)+' (bevestigd)':'—'),
      row('Verwachte sessie (onzeker)',a.predicted?euro(a.predicted.expectedCostEur)+' · pessimistisch '+euro(a.predicted.pessimisticCostEur):'—','muted'),
      row('Verwachte besparing',a.predicted?euro(a.predicted.expectedSavingEur)+' · minimaal '+euro(a.predicted.pessimisticSavingEur):'—'),
      ...Object.entries(a.perSession||{}).map(([k,v])=>row('Sessie '+k+' kWh (bekend)',v?euro(v.costEur):'niet haalbaar')),
      el('small','Alleen advies. Er wordt nooit automatisch iets gestart of uitgesteld.'));
    chart(sn.prices);
    const pr=sn.prices;fill('priceinfo',row('Prijssensor',pr.health?.ok?'actueel':pr.health?.reason||'onbekend',pr.health?.ok?'good':'bad'),row('Verwachting',pr.forecastStatus+' · horizon '+pr.horizonHours+' uur'),
      ...(pr.partialHours||[]).slice(0,3).map(h=>row('Deels bekend uur '+when(h.start),h.knownMinutes+' min bevestigd, rest verwachting')),...(pr.forecastNotes||[]).map(n=>el('small',n)),el('small',pr.explanation||''));
    const v=sn.vehicle;fill('vehicle',el('div','Kwaliteit: '+(ST[v.quality]||v.quality),'big '+(v.usableForAdvice?'good':'warn')),
      ...Object.entries(v.layers||{}).map(([k,x])=>row({vehicleReport:'Voertuigrapport',portalFile:'Portaalbestand',receipt:'Ontvangst in Home Assistant'}[k]||k,ST[x]||x,x==='current'?'good':'warn')),
      ...Object.entries(v.fields||{}).map(([k,x])=>row(k,(x.value!=null?x.value:'—')+' · '+(ST[x.status]||x.status),x.status==='current'?'':'warn')),
      ...(v.reasons||[]).slice(0,6).map(r=>el('small',nice(r))));
    const m=st?.latest?.monthForecast,c=st?.latest?.costs||{};
    fill('costs',row('Kosten deze maand (gemeten)',euro(c.knownMonthly??c.electricityMonth)),row('Prognose einde maand',m&&ok(m.monthlyForecast)?euro(m.monthlyForecast):'nog niet beschikbaar'),
      row('Bandbreedte',m&&m.rangeEur?euro(m.rangeEur[0])+' – '+euro(m.rangeEur[1]):'—'),row('Maanddoel (gemiddelde)',euro(c.targetEur)),
      ...(Array.isArray(m?.accuracy)&&m.accuracy.length?m.accuracy.slice(-3).reverse().map(e=>row('Prognose '+e.month,ok(e.actualEur)?euro(e.forecastEur)+' vs werkelijk '+euro(e.actualEur)+' ('+(e.actualEur?Math.round((e.forecastEur-e.actualEur)/e.actualEur*100):0)+'%)':euro(e.forecastEur)+' · '+({partial:'nog niet af te rekenen',not_comparable:'niet vergelijkbaar'}[e.realisation]||'wacht op maandeinde'))):[row('Eerdere prognoses vs gemeten','nog geen vastgelegd')]),
      el('small','Prognose uit de bestaande Energy Agent (alleen lezen); zij wordt hier naast de gemeten maandstanden gelegd.'));
    const sv=st?.savings||{};fill('savings',row('Kans volgens laatste plan',euro(sv.latestSimulatedOpportunityEur)+' (simulatie)'),row('Geschat achteraf',euro(sv.estimatedRealisedEur)+(sv.estimatedCount?' over '+sv.estimatedCount+' sessie(s)':'')),
      el('small','Een schatting op uurmetingen is geen bewezen besparing. Alleen echt gevolgde en achteraf beoordeelde sessies tellen.'));

    const bu=b.budget;
    if(!bu||bu.status!=='ok')fill('budget',el('p',bu&&bu.reason?'Jaarbudget niet beschikbaar: '+bu.reason:'Jaarbudget nog niet berekend.','muted'));
    else{
      const sm=bu.summary,MN=['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'],mon=k=>MN[Number(k.slice(5))-1]+' '+k.slice(2,4);
      const head=el('div',null,'mrow');head.append(el('span','mnd'),el('span','budget'),el('span','werkelijk'),el('span','cum. afw.'));
      const rowsN=bu.rows.map(r=>{const d=el('div',null,'mrow'+(r.status==='current'?' cur':''));
        const act=r.status==='actual'?euro(r.actualEur):r.status==='current'?(ok(r.projectedEur)?'≈ '+euro(r.projectedEur):ok(r.currentToDateEur)?euro(r.currentToDateEur)+' tot nu':'lopend'):r.status==='missing'?'ontbreekt':'—';
        const dev=r.status==='actual'?((r.cumulativeDeviationEur>=0?'+':'')+euro(r.cumulativeDeviationEur).replace('€ ','€')):'—';
        d.append(el('span',mon(r.month)),el('span',euro(r.budgetEur),'muted'),el('span',act,r.status==='missing'?'warn':''),el('span',dev,r.status==='actual'&&r.cumulativeDeviationEur>0?'warn':'good'));return d;});
      const advRows=bu.rows.filter(r=>r.status==='actual'&&ok(r.advanceEur)).slice(-3).map(r=>row('Voorschot '+mon(r.month),euro(r.advanceEur)+' betaald · kosten '+euro(r.actualEur)+(ok(r.settlementBalanceEur)?' · stand '+(r.settlementBalanceEur>=0?'+':'')+euro(r.settlementBalanceEur):'')));
      fill('budget',row('Jaarbudget (gemiddeld '+euro(bu.averageMonthlyBudgetEur)+' per maand)',euro(bu.annualBudgetEur)),row('Seizoensverdeling',({flat:'gelijkmatig (geen echt patroon)',own_history:'eigen historie',user:'opgegeven profiel'}[bu.profile.source]||bu.profile.source),bu.profile.source==='flat'?'warn':''),el('small',bu.profile.label),
        row('Werkelijk tot nu ('+sm.actualMonths+' mnd) / budget',euro(sm.ytdActualEur)+' / '+euro(sm.ytdBudgetEur)),row('Afwijking tot nu',(sm.ytdDeviationEur>=0?'+':'')+euro(sm.ytdDeviationEur),sm.ytdDeviationEur>0?'warn':'good'),
        row('Verwachte jaarkosten (schatting)',euro(sm.expectedYearEur)+(sm.expectedYearRangeEur?' ('+euro(sm.expectedYearRangeEur[0])+' – '+euro(sm.expectedYearRangeEur[1])+')':'')+' · '+({actual_plus_current_pace:'op huidig tempo',actual_plus_budget:'rest volgens budget'}[sm.expectedYearBasis]||'')),
        row('Benodigd gemiddeld termijnbedrag',euro(sm.requiredAverageInstallmentEur)+(ok(sm.currentAdvanceEur)&&sm.currentAdvanceEur>0?' · huidig voorschot '+euro(sm.currentAdvanceEur)+' (verschil '+(sm.advanceGapPerMonthEur>=0?'+':'')+euro(sm.advanceGapPerMonthEur)+')':'')),
        row('Om binnen budget te blijven',ok(sm.toStayInBudgetPerMonthEur)?euro(sm.toStayInBudgetPerMonthEur)+' per resterende maand':'—'),...advRows,
        el('small','Betrouwbaarheid: '+({low:'laag',medium:'matig'}[sm.confidence]||sm.confidence)+' · alles hieronder is een schatting, geen jaarafrekening.'),head,...rowsN,...bu.warnings.map(w=>el('small',w)),...bu.notes.map(n=>el('small',n)));
    }
    const L=b.learning;fill('learning',row('Beoordeelde adviezen',String(L.evaluatedDecisions)),row('Gemiddelde afwijking',ok(L.meanAbsErrorEurKwh)?eur3(L.meanAbsErrorEurKwh)+' €/kWh':'—'),row('Gemiddelde bias',ok(L.meanBiasEurKwh)?eur3(L.meanBiasEurKwh)+' €/kWh':'—'),
      row('Backtest',L.backtest?(L.backtest.status==='ok'?L.backtest.verdict+' · '+L.backtest.folds+' dagen':L.backtest.verdict||L.backtest.status):'—'),el('small',L.note));
    fill('decisions',...(b.decisions.length?b.decisions.map(d=>{const li=el('li');li.append(el('b',when(d.at)+' · '+((OUT[d.outcome]||[d.outcome])[0])),el('small',nice(d.reason)),el('small',d.evaluated?'achteraf beoordeeld':'nog niet beoordeeld'));return li;}):[el('li','Nog geen vastgelegde adviezen.','muted')]));
    fill('open',...(b.openChecks||[]).map(t=>{const li=el('li');li.textContent=t;return li;}));
    $('foot').textContent='Bijgewerkt '+when(b.generatedAt)+(b.errors&&b.errors.length?' · fout: '+b.errors.join('; '):'');
  }
  async function refresh(){
    try{const [b,s]=await Promise.all([fetch('beta',{cache:'no-store',credentials:'same-origin'}),fetch('status',{cache:'no-store',credentials:'same-origin'})]);if(!b.ok)throw Error('HTTP '+b.status);render(await b.json(),s.ok?await s.json():null);$('notice').textContent='';}
    catch(e){$('state').textContent='Niet bereikbaar';$('notice').textContent=e.message;}
  }
  refresh();setInterval(refresh,30000);
}
const card=(title,id,cls='')=>`<section${cls?` class="${cls}"`:''}><h2>${title}</h2><div id="${id}"></div></section>`;
const page='<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="color-scheme" content="dark"><meta name="apple-mobile-web-app-capable" content="yes"><title>Energy Agent Beta</title><style>'+style+'</style></head><body><main>'+
  '<header class="wide"><div><h1>Energy Agent <span class="beta pill">BETA</span></h1><small>Voorspelt en adviseert. Bedient niets.</small></div><span id="state" class="pill">Laden…</span></header><p id="notice" class="wide bad" role="status"></p>'+
  card('Laadadvies','advice','wide')+'<section class="wide"><h2>Prijzen: bevestigd tegenover verwacht</h2><div id="chart"></div><div id="priceinfo"></div></section>'+
  card('Jaarbudget en seizoen','budget','wide')+card('Voertuiggegevens','vehicle')+card('Kostenprognose','costs')+card('Besparing','savings')+card('Voorspellingen leren','learning')+
  card('Vastgelegde adviezen','decisions','wide')+'<section class="wide"><h2>Open punten voor praktijkacceptatie</h2><ul id="open"></ul></section><small id="foot" class="wide"></small></main><script>('+client.toString()+')()</script></body></html>';
module.exports={page};
