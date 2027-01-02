'use strict';
// Energy Agent BETA 0.5.0-beta.3 · mobile-first dashboard met vijf tabbladen en een vaste onderste navigatiebalk. Alle gegevens gaan via textContent; geen HTML uit data, geen externe bronnen.
const style=`
:root{--bg:#061520;--card:#0e2734;--card2:#12384a;--line:#1f4b58;--text:#eaf7f5;--muted:#93bdb8;--good:#5fe0ad;--warn:#ffcf73;--bad:#ff8d80;--fc:#7cc4ff;--grey:#8aa3a6}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}html,body{margin:0}body{background:radial-gradient(1200px 500px at 50% -200px,#10394a,var(--bg)) fixed;color:var(--text);font:15px/1.4 system-ui,-apple-system,sans-serif;-webkit-text-size-adjust:100%}
header{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:calc(8px + env(safe-area-inset-top)) 14px 8px;background:rgba(6,21,32,.92);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
h1{font-size:1.05rem;margin:0;display:flex;align-items:center;gap:8px}h2{font-size:.72rem;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);margin:0 0 8px;font-weight:650}
.pill{border-radius:99px;padding:3px 10px;font-size:.74rem;font-weight:700;border:1px solid var(--line);white-space:nowrap}.beta{color:#ffb86b;border-color:#ffb86b}
main{max-width:1000px;margin:auto;padding:10px 12px calc(86px + env(safe-area-inset-bottom));display:grid;gap:10px}
@media(min-width:800px){main{grid-template-columns:1fr 1fr}.wide{grid-column:1/-1}}
section{background:linear-gradient(180deg,#112e3c,var(--card));border:1px solid var(--line);border-radius:16px;padding:12px 13px;min-width:0}
.tab{display:none}.tab.on{display:contents}
nav{position:fixed;left:0;right:0;bottom:0;z-index:9;display:grid;grid-template-columns:repeat(5,1fr);background:rgba(6,21,32,.96);backdrop-filter:blur(10px);border-top:1px solid var(--line);padding:4px 4px calc(4px + env(safe-area-inset-bottom))}
nav button{background:none;border:0;color:var(--muted);font:inherit;font-size:.68rem;padding:6px 2px;min-height:48px;display:flex;flex-direction:column;align-items:center;gap:2px;border-radius:12px;cursor:pointer}
nav button svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}nav button.on{color:var(--text);background:var(--card2)}
.good{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}.grey{color:var(--grey)}.fc{color:var(--fc)}.muted,small{color:var(--muted);font-size:.8rem}small{display:block;margin-top:3px}
.big{font-size:1.45rem;font-weight:760;line-height:1.15}.kpi{font-size:1.15rem;font-weight:720;font-variant-numeric:tabular-nums}
.row{display:flex;justify-content:space-between;gap:10px;border-top:1px solid var(--line);padding:7px 0;overflow-wrap:anywhere}.row:first-of-type{border-top:0}.row span{color:var(--muted);flex:0 1 50%}.row b.ent{font-size:.78rem;font-weight:600;word-break:break-all}.row b{flex:1 1 50%;text-align:right;font-variant-numeric:tabular-nums}
.tiles{display:grid;grid-template-columns:repeat(2,1fr);gap:8px}.tile{border:1px solid var(--line);border-radius:12px;padding:8px 10px;min-width:0}.tile b{display:block;font-size:1.05rem;font-variant-numeric:tabular-nums}
.chip{display:inline-block;border-radius:8px;padding:1px 8px;font-size:.74rem;font-weight:700;border:1px solid currentColor}
details{border-top:1px solid var(--line);margin-top:8px;padding-top:6px}summary{cursor:pointer;color:var(--muted);font-size:.82rem;min-height:30px;display:flex;align-items:center}details>div,details>ul{margin-top:6px}
ul{list-style:none;margin:0;padding:0}li{border-top:1px solid var(--line);padding:8px 0;overflow-wrap:anywhere}li:first-child{border-top:0}
svg.chart{width:100%;display:block;touch-action:manipulation}.legend{display:flex;gap:12px;flex-wrap:wrap;font-size:.76rem;color:var(--muted);margin-top:4px}.legend i{display:inline-block;width:12px;height:9px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.seg{display:flex;gap:6px;margin:0 0 8px}.seg button{flex:1;min-height:40px;border-radius:10px;border:1px solid var(--line);background:none;color:var(--muted);font:inherit}.seg.wrap{flex-wrap:wrap}.seg.wrap button{flex:1 1 40%}.seg button.on{background:var(--card2);color:var(--text);border-color:var(--fc)}
.tip{min-height:38px;border:1px dashed var(--line);border-radius:10px;padding:6px 9px;margin-top:6px;font-size:.84rem}
.mrow{display:grid;grid-template-columns:3.4em 1fr 1fr 1fr;gap:6px;border-top:1px solid var(--line);padding:6px 0;font-variant-numeric:tabular-nums;font-size:.86rem;white-space:nowrap}.mrow span:not(:first-child){text-align:right}
p{margin:6px 0}p:empty{display:none}`;
function client(){
  const $=id=>document.getElementById(id),ok=Number.isFinite;
  const el=(t,x,c)=>{const n=document.createElement(t);if(x!=null)n.textContent=x;if(c)n.className=c;return n;};
  const euro=n=>ok(n)?new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format(n):'—';
  const eur3=n=>ok(n)?new Intl.NumberFormat('nl-NL',{minimumFractionDigits:3,maximumFractionDigits:3}).format(n):'—';
  const kwh=n=>ok(n)?new Intl.NumberFormat('nl-NL',{maximumFractionDigits:1}).format(n)+' kWh':'—';
  const when=s=>s?new Date(s).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',weekday:'short',hour:'2-digit',minute:'2-digit'}):'—';
  const hm=s=>s?new Date(s).toLocaleTimeString('nl-NL',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit'}):'';
  const nice=s=>String(s==null?'':s).replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g,m=>when(m));
  const fill=(id,...n)=>$(id).replaceChildren(...n.flat().filter(Boolean));
  const row=(a,b,c)=>{const d=el('div',null,'row');d.append(el('span',a),el('b',b,c));return d;};
  const det=(title,...n)=>{const d=el('details');d.append(el('summary',title),...n.flat().filter(Boolean));return d;};
  const chip=(t,c)=>el('span',t,'chip '+c);
  const OUT={NOW_OR_KNOWN_WINDOW:['Laad op het beste bevestigde moment','good'],WAIT_AND_RECHECK:['Wachten kan voordeliger zijn','warn'],UNCERTAIN:['Nog geen advies mogelijk','grey'],NO_CHARGE_NEEDED:['Geen laadbehoefte','good']};
  const SES={feasible:['haalbaar','good'],infeasible:['onhaalbaar','bad'],not_assessable:['niet te beoordelen','grey']};
  const LAB={measurement:'gemeten',estimate:'schatting',manual:'handmatig opgegeven',forecast:'verwachting',known:'bevestigd',missing:'ontbreekt'};
  const ST={current:'actueel',stale:'verouderd',unknown:'onbekend',unavailable:'niet beschikbaar',conflicting:'tegenstrijdig',unverifiable:'niet verifieerbaar'};
  const LEVEL={unknown:['Niet te beoordelen','grey'],indicative:['Indicatief','warn'],ok:['Binnen budget','good'],watch:['Let op','warn'],over:['Boven budget','bad']};
  const STATE_NL={connected:'aangesloten',disconnected:'niet aangesloten',not_charging:'niet aan het laden',charging:'aan het laden',readyforcharging:'klaar om te laden',ready_for_charging:'klaar om te laden',unavailable:'niet beschikbaar',unknown:'onbekend',on:'aan',off:'uit'};
  const FIELD={socPct:'Batterijpercentage',capacityKwh:'Batterijcapaciteit',availableKwh:'Beschikbare energie',targetPct:'Gewenst laadpercentage',odometerKm:'Kilometerstand'};
  const S='http://www.w3.org/2000/svg',svg=(t,a)=>{const n=document.createElementNS(S,t);for(const k in a)n.setAttribute(k,a[k]);return n;};
  let state={tab:'overzicht',session:'30',program:'was-eco',data:null,sel:null};
  function priceChart(box,sn,tipId,session){
    box.replaceChildren();const pr=sn.prices;
    const rows=[...(pr.knownHours||[]).map(h=>({t:Date.parse(h.start),p:h.priceEurKwh,k:true})),...(pr.forecastHours||[]).map(h=>({t:Date.parse(h.start),p:h.priceEurKwh,lo:h.low,hi:h.high,k:false}))].filter(r=>ok(r.t)).sort((a,b)=>a.t-b.t).slice(0,72);
    if(!rows.length){box.append(el('p','Geen prijzen om te tonen: '+nice((pr.problems[0]||{}).uitleg||'geen gegevens'),'muted'));return;}
    const s=sn.advice.sessions&&sn.advice.sessions[session],blocks=(s&&s.blocks||[]).map(b=>[Date.parse(b.start),Date.parse(b.end)]);
    const vals=rows.flatMap(r=>[r.p,r.lo,r.hi]).filter(ok),lo=Math.min(0,...vals),hi=Math.max(...vals),span=(hi-lo)||1,W=320,H=150,top=8,bot=22,bw=W/rows.length,y=v=>H-bot-(v-lo)/span*(H-bot-top);
    const g=svg('svg',{viewBox:`0 0 ${W} ${H}`,class:'chart',role:'img','aria-label':'Bevestigde en verwachte uurprijzen'});g.style.height='170px';
    g.append(svg('line',{x1:0,x2:W,y1:y(0),y2:y(0),stroke:'#1f4b58','stroke-width':.6}));
    rows.forEach((r,i)=>{
      const x=i*bw+.8,y0=y(0),yv=y(r.p),h=Math.max(1,Math.abs(y0-yv)),yy=r.p>=0?yv:y0,inPlan=blocks.some(b=>r.t<b[1]&&r.t+3600e3>b[0]);
      g.append(svg('rect',r.k?{x,y:yy,width:Math.max(.8,bw-1.6),height:h,fill:inPlan?'#ffcf73':'#5fe0ad',rx:1}:{x,y:yy,width:Math.max(.8,bw-1.6),height:h,fill:'none',stroke:inPlan?'#ffcf73':'#7cc4ff','stroke-width':1.1,'stroke-dasharray':'2.5 1.8',rx:1}));
      if(!r.k&&ok(r.lo))g.append(svg('line',{x1:x+bw/2-.8,x2:x+bw/2-.8,y1:y(r.lo),y2:y(r.hi),stroke:'#7cc4ff','stroke-width':.8}));
      if(inPlan)g.append(svg('rect',{x,y:H-bot+3,width:Math.max(.8,bw-1.6),height:3,fill:'#ffcf73',rx:1}));
      if(i%Math.max(1,Math.round(rows.length/8))===0){const tx=svg('text',{x:x+bw/2,y:H-6,'text-anchor':i===0?'start':'middle','font-size':7,fill:'#93bdb8'});tx.textContent=hm(new Date(r.t).toISOString());g.append(tx);}
      const hit=svg('rect',{x:i*bw,y:0,width:bw,height:H-bot,fill:'transparent',tabindex:0,'data-i':i});const pick=()=>{state.sel=i;$(tipId).textContent=when(new Date(r.t).toISOString())+' · '+eur3(r.p)+' €/kWh · '+(r.k?'bevestigd tarief':'verwachting'+(ok(r.lo)?' (bandbreedte '+eur3(r.lo)+' – '+eur3(r.hi)+')':''))+(inPlan?' · in de laadplanning':'');};
      hit.addEventListener('click',pick);hit.addEventListener('focus',pick);g.append(hit);
    });
    const nowI=rows.findIndex(r=>r.t+3600e3>Date.now());if(nowI>=0)g.append(svg('line',{x1:nowI*bw,x2:nowI*bw,y1:0,y2:H-bot,stroke:'#eaf7f5','stroke-width':.7,'stroke-dasharray':'1.5 1.5'}));
    box.append(g);
    const l=el('div',null,'legend'),mk=(c,t,dash)=>{const s=el('span');const i=el('i');i.style.background=dash?'transparent':c;if(dash){i.style.border='2px dashed '+c;}s.append(i,document.createTextNode(t));return s;};
    l.append(mk('#5fe0ad','bevestigd'),mk('#7cc4ff','verwacht (streep = bandbreedte)',true),mk('#ffcf73','in laadplanning'));box.append(l);
  }
  function budgetChart(box,bu){
    box.replaceChildren();const rows=bu.rows,MN=['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'];
    const vals=rows.flatMap(r=>[r.budgetEur,r.actualEur,r.projectedEur]).filter(ok),hi=Math.max(...vals,1),W=320,H=140,bw=W/12,y=v=>H-18-(v/hi)*(H-30);
    const g=svg('svg',{viewBox:`0 0 ${W} ${H}`,class:'chart',role:'img','aria-label':'Maandbudget en werkelijke kosten'});g.style.height='160px';
    rows.forEach((r,i)=>{const x=i*bw+2,w=bw-4;
      g.append(svg('rect',{x,y:y(r.budgetEur),width:w,height:Math.max(1,H-18-y(r.budgetEur)),fill:'none',stroke:'#93bdb8','stroke-width':1,rx:2}));
      if(r.status==='actual')g.append(svg('rect',{x:x+3,y:y(r.actualEur),width:w-6,height:Math.max(1,H-18-y(r.actualEur)),fill:r.actualEur<=r.budgetEur?'#5fe0ad':'#ffcf73',rx:1.5}));
      else if(r.status==='current'&&ok(r.projectedEur))g.append(svg('rect',{x:x+3,y:y(r.projectedEur),width:w-6,height:Math.max(1,H-18-y(r.projectedEur)),fill:'none',stroke:'#7cc4ff','stroke-dasharray':'2.5 1.8',rx:1.5}));
      else if(r.status==='missing'||r.status==='other_contract'){const t=svg('text',{x:x+w/2,y:H-24,'text-anchor':'middle','font-size':8,fill:'#8aa3a6'});t.textContent=r.status==='missing'?'?':'—';g.append(t);}
      const t=svg('text',{x:x+w/2,y:H-5,'text-anchor':'middle','font-size':7.5,fill:'#93bdb8'});t.textContent=MN[Number(r.month.slice(5))-1];g.append(t);
    });box.append(g);
    const l=el('div',null,'legend');const a=el('span'),b=el('span'),c=el('span');const i1=el('i');i1.style.cssText='border:1.5px solid #93bdb8';const i2=el('i');i2.style.background='#5fe0ad';const i3=el('i');i3.style.cssText='border:2px dashed #7cc4ff';
    a.append(i1,document.createTextNode('budget'));b.append(i2,document.createTextNode('werkelijk (gemeten/opgegeven/import)'));c.append(i3,document.createTextNode('lopende maand: schatting'));l.append(a,b,c);box.append(l);
  }
  function vehicleBlock(d){
    const sn=d.snapshot,v=sn.vehicle,vs=d.vehicleStatus||{};
    const nodes=[el('div','Gegevenskwaliteit: '+(ST[v.quality]||v.quality),'kpi '+(v.usableForAdvice?'good':'warn')),...(v.usableForAdvice?[]:[el('small','Eerste reden: '+nice((v.reasons||[])[0]||'onbekend')+' · de handmatige laadbehoefte blijft bruikbaar.')])];
    for(const [k,x] of Object.entries(v.fields||{}))nodes.push(row(FIELD[k]||k,(x.value!=null?x.value:'—')+' · '+(ST[x.status]||x.status),x.status==='current'?'':'warn'));
    for(const [k,x] of Object.entries(vs))nodes.push(row(x.label,(STATE_NL[x.state]||x.state)+(x.unit?' '+x.unit:'')+(ok(x.ageMinutes)?' · '+x.ageMinutes+' min geleden':'')));
    nodes.push(det('Tijdlagen en redenen',Object.entries(v.layers||{}).map(([k,x])=>row({vehicleReport:'Laatste voertuigcontact',portalFile:'Portaalbestand',receipt:'Ontvangst in Home Assistant'}[k]||k,ST[x]||x,x==='current'?'good':'warn')),(v.reasons||[]).slice(0,8).map(r=>el('small',nice(r)))));
    return nodes;
  }
  function sessions(sn){
    const ss=sn.advice.sessions||{};return Object.values(ss).map(s=>{
      const [t,c]=SES[s.status]||[s.status,'grey'],box=el('div');box.append(row(s.kwh+' kWh',t,c));
      if(s.status==='feasible')box.append(row('Kosten (bevestigde prijzen)',euro(s.costEur)+' · '+eur3(s.avgEurKwh)+' €/kWh'),row('Laadtijd / laatste start',(s.chargeHours||0).toFixed(1).replace('.',',')+' uur · '+when(s.latestStart)),...(s.blocks||[]).slice(0,4).map(b=>el('small',when(b.start)+' – '+hm(b.end)+' · '+kwh(b.kwh)+' · '+euro(b.costEur))),...(s.note?[el('small',nice(s.note))]:[]));
      else box.append(el('small',nice(s.reason),c));
      return box;});
  }
  // Laadplannen van de basisanalyse naast elkaar. Die rekent tot de vertrektijd zelf, zonder de marge van het advies.
  function compare(plan){
    if(!plan||plan.status!=='ready')return [el('p',nice(plan&&plan.reason)||'Nog geen vergelijking beschikbaar.','muted')];
    const out=[el('small','Vertrek '+when(plan.departAt)+(plan.completeHorizon?'':' · niet alle prijzen tot vertrek zijn bekend'),plan.completeHorizon?'':'warn')];
    for(const s of plan.sessions){
      const box=el('div');box.append(el('h2',s.kwh+' kWh'));
      if(!s.feasible)box.append(el('small','Niet haalbaar binnen de bekende prijzen: '+kwh(s.shortfallKwh)+' tekort.','warn'));
      for(const p of s.comparison||[]){
        if(!p.available){box.append(row(p.label,'niet te vergelijken','grey'),el('small',p.reason));continue;}
        const h=Math.floor(p.marginMinutes/60);
        box.append(row(p.label+(p.chosen?' (laagste kosten)':''),euro(p.costEur),p.chosen?'good':''),el('small','Klaar '+when(p.readyAt)+', '+h+' u '+(p.marginMinutes-h*60)+' min vóór vertrek · zon '+kwh(p.solarKwh)),el('small',p.blocks.map(b=>when(b.start)+' – '+when(b.end)).join(', ')));
      }
      out.push(box);
    }
    out.push(el('small','Simulatie op bekende prijzen, zonder de veiligheidsmarge van het advies hierboven. '+plan.assumptions.join(' ')));
    return out;
  }
  // Wasmachine en vaatwasser: alleen tonen; knoppen in plaats van een keuzelijst, omdat de pagina zichzelf ververst.
  function appliance(ap){
    const s=el('section');s.append(el('h2','Wasmachine en vaatwasser'));
    const p=ap&&(ap.programs.find(x=>x.id===state.program)||ap.programs[0]);
    if(!p){s.append(el('p','Wordt kort na de start berekend.','muted'));return s;}
    const seg=el('div',null,'seg wrap');for(const x of ap.programs){const b=el('button',x.label);b.type='button';b.className=x.id===p.id?'on':'';b.setAttribute('aria-pressed',String(x.id===p.id));b.onclick=()=>{state.program=x.id;render(state.data,state.st);};seg.append(b);}
    s.append(seg);
    if(p.status!=='ok')s.append(el('div','Nog geen startmoment','kpi grey'),el('small',nice(p.reason)));
    else{
      const diff=p.savingEur,small=ok(diff)&&Math.abs(diff)<.005,amount=ok(diff)?(small?'minder dan € 0,01':euro(Math.abs(diff))):'';
      s.append(el('div','Start '+when(p.startAt),'big good'),
        el('p',!ok(diff)?'Verschil met nu starten is niet te berekenen: niet alle prijzen voor nu zijn bekend.':small?'Verschil met nu starten ('+hm(ap.computedAt)+'): '+amount+'.':diff>0?amount+' goedkoper dan nu starten ('+hm(ap.computedAt)+').':'Nu starten ('+hm(ap.computedAt)+') is '+amount+' goedkoper dan morgenochtend.',ok(diff)&&diff<=-.005?'warn':''),
        row('Kosten morgenochtend',euro(p.costEur)),row('Kosten bij nu starten',euro(p.nowCostEur)),row('Klaar om',when(p.readyAt)));
      if(!p.complete)s.append(el('small','Nog niet alle prijzen van de ochtend zijn bekend; later kan een ander moment goedkoper zijn.','warn'));
    }
    s.append(el('small','Start tussen 06:00 en 12:00, alleen met bevestigde prijzen. Aanname: '+new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2}).format(p.kwh)+' kWh in '+p.minutes+' minuten, gelijk verdeeld; je machine kan afwijken. De app schakelt niets.'));
    return s;
  }
  function render(d,st){
    state.data=d;const sn=d.snapshot,bu=d.budget,m=d.management||{};
    $('state').textContent='v'+d.version+' · alleen lezen';
    if(!sn){const s0=el('section',null,'wide');s0.append(el('p','Nog geen momentopname. De eerste berekening start kort na het opstarten.','muted'));fill('t-overzicht',s0);return;}
    const a=sn.advice,[olabel,ocls]=OUT[a.outcome]||[a.outcome,'warn'],lv=bu&&bu.status==='ok'?LEVEL[bu.summary.level]:null,P=st?.latest?.powerW||{};
    // ---- Overzicht
    const adv=el('section',null,'wide');adv.append(el('h2','Belangrijkste advies'),el('div',olabel,'big '+ocls),el('p',nice(a.reason)));
    if(a.latestSafeStart)adv.append(row('Laatste veilige laadstart',when(a.latestSafeStart)));if(a.recheckAt)adv.append(row('Opnieuw beoordelen om',when(a.recheckAt)));
    adv.append(el('small','Alleen advies: er wordt nooit iets automatisch gestart, uitgesteld of bediend.'));
    const now=el('section');now.append(el('h2','Energie nu'));const tl=el('div',null,'tiles');
    const pw=n=>ok(n)?(Math.abs(n)>=1000?(n/1000).toFixed(1).replace('.',',')+' kW':Math.round(n)+' W'):'—';
    for(const [l,v] of [['Net',pw(P.net)],['Zonnepanelen',pw(P.solar)],['Laden',pw(P.charger)],['Huis',pw(P.house)],['Stroomprijs nu',ok(sn.prices.currentPriceEurKwh)?eur3(sn.prices.currentPriceEurKwh)+' €/kWh':'—']]){const t=el('div',null,'tile');t.append(el('small',l),el('b',v));if(l==='Laden'&&st?.latest?.readings?.charger?.lastChanged)t.append(el('small','laatste wijziging '+when(st.latest.readings.charger.lastChanged)));tl.append(t);}
    now.append(tl);
    const sb=st?.latest?.patterns?.standby;
    if(sb){now.append(row('Laagste verbruik \'s nachts (week)',ok(sb.currentW)?pw(sb.currentW)+(ok(sb.referenceW)?' · eerder '+pw(sb.referenceW):''):'nog te weinig nachten',sb.status==='rising'?'warn':''));
      if(sb.weeks?.length)now.append(det('Sluipverbruik per week',...[...sb.weeks].reverse().map(w=>row(w.from.slice(8)+'-'+w.from.slice(5,7)+' t/m '+w.to.slice(8)+'-'+w.to.slice(5,7),pw(w.watts)+' · '+w.nights+(w.nights===1?' nacht':' nachten'))),el('small','Van 00:00 tot 06:00, zonder de kwartieren rond het laden van de auto. Een korte nacht kan iets te hoog uitvallen; de vergelijking gebruikt daarom hetzelfde tijdvak van eerdere nachten.'+(sb.practice==='unknown'?' Onbekend of de praktijkruimte in de huissensor meetelt.':''))));}
    const why={charging:'te lang geladen',charger_unknown:'laden onbekend',few_measurements:'te weinig metingen',house_missing:'huissensor had geen metingen',house_net_missing:'huissensor had geen metingen, net of laadpaal ook niet',practice_unknown:'praktijk onbekend'},uur=h=>String(h).replace('.',',')+' uur';
    if(sb?.nights?.length)now.append(det('Welke nachten tellen mee',...[...sb.nights].reverse().map(n=>row(n.date.slice(8)+'-'+n.date.slice(5,7),n.reason?'telt niet mee: '+(why[n.reason]||'onbekend'):pw(n.watts)+' · '+uur(n.hours)+' bruikbaar'+(n.calculated?' · '+n.calculated+(n.calculated===1?' kwartier':' kwartieren')+' berekend':''))),el('small','Een nacht telt mee als minstens 2 uur achter elkaar vaststaat dat de auto niet laadde en er genoeg is gemeten. Berekend = net min laadpaal, als de huissensor niets meldde en de zon onder was.')));
    const bud=el('section');bud.append(el('h2','Jaarbudget'));
    if(!bu||bu.status!=='ok')bud.append(el('p',bu&&bu.reason?'Niet beschikbaar: '+bu.reason:'Nog niet berekend.','muted'));
    else{const s=bu.summary;bud.append(el('div',lv[0],'big '+lv[1]),el('small',s.levelReason),row('Verwachte jaarkosten',euro(s.expectedYearEur)+' (schatting)'),row('Jaarbudget',euro(bu.annualBudgetEur)+' · gem. '+euro(bu.averageMonthlyBudgetEur)+'/mnd'),row('Benodigd gemiddeld termijnbedrag',euro(s.requiredAverageInstallmentEur)),el('small',s.installment.text));}
    const kans=el('section',null,'wide');kans.append(el('h2','Besparingskansen (schattingen)'));
    const feas=Object.values(a.sessions||{}).filter(x=>x.status==='feasible');
    if(a.predicted)kans.append(row('Wachten op goedkopere uren (verwacht)',euro(a.predicted.expectedSavingEur)+' · minimaal '+euro(a.predicted.pessimisticSavingEur),'warn'),el('small','Gebaseerd op verwachte prijzen; niet bevestigd.'));
    feas.forEach(x=>kans.append(row('Sessie '+x.kwh+' kWh op de goedkoopste bevestigde uren',euro(x.costEur)+' · '+eur3(x.avgEurKwh)+' €/kWh')));
    if(!feas.length&&!a.predicted)kans.append(el('p','Nog geen kansen te tonen: '+(Object.values(a.sessions||{})[0]?.reason?nice(Object.values(a.sessions)[0].reason):'ontbrekende gegevens')+'.','muted'));
    const tips=el('section',null,'wide');tips.append(el('h2','Adviezen'));
    for(const x of d.advice||[]){const b=el('div');b.style.marginBottom='12px';b.append(el('b',x.title,x.tone==='good'?'good':x.tone==='watch'?'warn':''),el('small',x.text),...(x.action?[el('small',x.action)]:[]),...(x.basis?[el('small',x.basis,'muted')]:[]));tips.append(b);}
    if(!(d.advice||[]).length)tips.append(el('p','Niets opvallends op dit moment.','muted'));
    const uw=(d.usageWeather||[]).filter(u=>!(d.advice||[]).some(x=>x.id.startsWith(u.channel+'-weather-')));
    if(uw.length)tips.append(det('Verbruik en buitentemperatuur',...uw.map(u=>row(u.name,u.text))));
    // Vloerverwarming: badkamer is altijd een schatting; zonder genoeg metingen "leert nog", nooit 0.
    const F=d.floorHeating,fl=el('section',null,'wide');fl.append(el('h2','Badkamervloer (schatting)'));
    if(!F||!F.asOf)fl.append(el('p',F&&F.error?'Niet beschikbaar: '+F.error:'Wordt kort na de start berekend.','muted'));
    else{
      const n1=n=>ok(n)?new Intl.NumberFormat('nl-NL',{minimumFractionDigits:1,maximumFractionDigits:1}).format(n):'—',pct=n=>Math.round(n*100)+'%',learn=F.status!=='ok',n2=n=>new Intl.NumberFormat('nl-NL',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n),band=x=>n1(x.low)===n1(x.high)?n2(x.low)+' – '+n2(x.high):n1(x.low)+' – '+n1(x.high);
      const tile=(l,x,t)=>{const b=el('div',null,'tile'),gone=!x||!x.coverage;b.append(el('small',l),el('b',gone?'geen gegevens':ok(x.kwh)?'± '+n1(x.kwh)+' kWh':'leert nog'));
        if(!gone&&ok(x.kwh))b.append(el('small',band(x)+' kWh · '+(ok(x.costEur)?euro(x.costEur):'prijs onbekend')),el('small',x.cycles+' keer aan · '+Math.round(x.minutes)+' min'));
        if(!gone&&x.coverage<.9)b.append(el('small','onvolledig: '+pct(x.coverage)+' gemeten','warn'));if(t)b.append(el('small',t));return b;};
      const tl2=el('div',null,'tiles'),A=F.average,av=el('div',null,'tile');
      av.append(el('small','Gemiddeld per dag'),el('b',A?'± '+n1(A.kwh)+' kWh':learn?'leert nog':'nog geen hele dag'),...(A?[el('small',band(A)+' kWh · '+(ok(A.costEur)?euro(A.costEur):'prijs onbekend')),el('small',n1(A.cycles)+' keer aan · '+Math.round(A.minutes)+' min · '+A.days+' dag(en)')]:[]));
      tl2.append(tile('Vandaag',F.today,'tot '+when(F.asOf)),tile('Gisteren',F.yesterday),av);fl.append(tl2);
      if(learn)fl.append(el('p','Leert nog: '+F.cyclesSeen+' van '+F.cyclesNeeded+' schone verwarmingsbeurten gevonden.','muted'));
      else fl.append(el('small','Geleerd: ongeveer '+Math.round(F.cycle.w)+' W, '+Math.round(F.cycle.minutes)+' minuten en '+new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2}).format(F.cycle.kwh)+' kWh per keer.'));
      const C=F.comparison,E=F.effect;
      fl.append(row('Gisteren tegenover normaal',C.status==='higher'?'meer':C.status==='lower'?'minder':C.status==='normal'?'normaal':C.status==='learning'?'leert nog ('+C.daysUsed+' van '+C.daysNeeded+' vergelijkbare dagen)':'niet te beoordelen'),
        row('Effect van 1 °C lager',E.status==='ok'?'± '+n1(E.perDegreeKwh)+' kWh per dag minder':E.status==='learning'?'nog te weinig dagen met verschillende instellingen':'nog niet aantoonbaar'));
      const day=x=>{const bits=[ok(x.kwh)?'± '+n1(x.kwh)+' kWh':x.coverage?'leert nog':'geen gegevens',x.cycles==null?null:x.cycles+'×',x.disturbed?x.disturbed+' verstoord':null,x.unknown?x.unknown+' niet te beoordelen':null,x.coverage<.9?pct(x.coverage)+' gemeten':null];return row(x.date,bits.filter(Boolean).join(' · '),x.coverage<.9?'warn':'');};
      fl.append(det('Per dag',...F.days.map(day),el('small','Verstoord = tegelijk met andere apparaten; dan telt het gewone verbruik per keer.')));
      const P=F.practice,ph=x=>row(x.date,ok(x.practice.kwh)?'totaal '+n1(x.practice.kwh)+' kWh'+(ok(x.practice.heatingKwh)?' · verwarming ± '+n1(x.practice.heatingKwh)+' kWh':'')+(x.practice.coverage<.9?' · '+pct(x.practice.coverage)+' gemeten':''):'geen gegevens',x.practice.coverage<.9?'warn':'');
      fl.append(det('Praktijk per dag',...F.days.map(ph),el('small',P.separated?'Blokken van ongeveer '+Math.round(P.w)+' W gaan samen met een stijgende temperatuur en tellen als verwarming.':'Alleen praktijk totaal: '+P.reason+'.')));
      [...F.problems,...(F.error?[F.error]:[])].forEach(x=>fl.append(el('small',x,'warn')));
    }
    // Cv-ketel: warmtevraag is niet de vlam; de drie delen zijn een schatting en samen het dagtotaal.
    const K=d.boiler,cv=el('section',null,'wide');cv.append(el('h2','Cv-ketel (schatting)'));
    if(!K||!K.asOf)cv.append(el('p',K&&K.error?'Niet beschikbaar: '+K.error:'Wordt kort na de start berekend.','muted'));
    else{
      const m3=n=>ok(n)?new Intl.NumberFormat('nl-NL',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n)+' m³':'—',dur=n=>{const m=Math.round(n);return m<60?m+' min':Math.floor(m/60)+' u '+m%60+' min';},pc=n=>Math.round(n*100)+'%';
      const clock=t=>new Date(t).toLocaleTimeString('nl-NL',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit'}),part=x=>ok(x.heatingM3)?'verwarming '+m3(x.heatingM3)+' · warm water '+m3(x.waterM3)+' · onduidelijk '+m3(x.unclearM3):x.demandCoverage===0?'verdeling onbekend':'verdeling: leert nog';
      const run=x=>ok(x.starts)?x.starts+' keer aan · '+dur(x.minutes)+(x.firstStart?' · eerste start '+clock(x.firstStart):''):'warmtevraag onbekend';
      const wash=x=>{const s=x.showers;if(!s)return 'douches: onbekend';return (s.count===0?'geen douche herkend':'± '+s.count+(s.count===1?' douche':' douches')+(s.list.length?' ('+s.list.map(y=>'rond '+clock(y.t)+', '+y.minMinutes+'–'+y.maxMinutes+' min'+(y.long?', mogelijk meer dan één of een bad':'')).join('; ')+')':''))+(s.possible?' · '+s.possible+' mogelijk tijdens verwarmen':'');};
      const box=(l,x,t)=>{const b=el('div',null,'tile');b.append(el('small',l),el('b',x&&ok(x.totalM3)?m3(x.totalM3):'geen gegevens'));if(x){if(ok(x.totalM3))b.append(el('small',part(x)));b.append(el('small',run(x)),el('small',wash(x)));if(x.coverage<.9)b.append(el('small','onvolledig: '+pc(x.coverage)+' gemeten','warn'));}if(t)b.append(el('small',t));return b;};
      const tk=el('div',null,'tiles'),G=K.average,ga=el('div',null,'tile');ga.append(el('small','Gemiddeld per dag'),el('b',G?m3(G.totalM3):'leert nog'),...(G?[el('small',part(G)),el('small',Math.round(G.starts)+' keer aan · '+dur(G.minutes)+' · '+G.days+' dag(en)'),el('small','± '+new Intl.NumberFormat('nl-NL',{maximumFractionDigits:1}).format(G.showers)+' douches per dag')]:[]));
      tk.append(box('Vandaag',K.today,'tot '+when(K.asOf)),box('Gisteren',K.yesterday),ga);cv.append(tk);
      if(K.status!=='ok')cv.append(el('p','Leert nog: '+K.turnsSeen+' van '+K.turnsNeeded+' bruikbare beurten gemeten.','muted'));
      cv.append(row('Pendelen',K.cycling.active?'op '+K.cycling.days+' van '+K.cycling.measuredDays+' dagen: controleren':K.cycling.measuredDays<K.cycling.needed?'leert nog ('+K.cycling.measuredDays+' van '+K.cycling.needed+' volledige dagen)':'niet op meerdere dagen gezien',K.cycling.active?'warn':''),el('small','Grens: '+K.cycling.limit+', op minstens '+K.cycling.needed+' van de laatste 7 dagen.'));
      const dayBox=x=>{const b=el('div');b.append(row(x.date,ok(x.totalM3)?m3(x.totalM3):'geen gasgegevens',x.coverage<.9?'warn':''),el('small',[ok(x.totalM3)?part(x):null,run(x),wash(x),x.showers&&x.showers.short?x.showers.short+' keer kort warm water':null,x.shortTurns?x.shortTurns+' kort':null,x.withoutGas?x.withoutGas+' zonder gas':null,x.coverage<.9?pc(x.coverage)+' gemeten':null].filter(Boolean).join(' · ')));return b;};
      cv.append(det('Per dag',...K.days.map(dayBox),el('small','Aan = warmtevraag van de thermostaat, niet de vlam. Onduidelijk = veel meer gas dan gewoon tijdens verwarmen, of een moment zonder meting.'),el('small','Douches zijn afgeleid uit het gas, niet gemeten. Twee douches met minder dan ongeveer 10 minuten ertussen tellen als één; een bad of lange afwas kan op een douche lijken.')));
      [...K.problems,...(K.error?[K.error]:[])].forEach(x=>cv.append(el('small',x,'warn')));
    }
    fill('t-overzicht',adv,tips,now,appliance(d.appliances),fl,cv,bud,kans);
    // ---- Slim laden
    const veh=el('section');veh.append(el('h2','Cupra Born en Alfen'),...vehicleBlock(d));
    const need=el('section');need.append(el('h2','Laadbehoefte'));const ne=sn.neededEnergy;
    need.append(el('div',ne.value!=null?kwh(ne.value):'Onbekend',ne.value!=null?'kpi':'kpi warn'),el('small',ne.value!=null?(LAB[ne.label]||ne.label)+' · netenergie':nice(ne.reason||'')));
    const ind=ne.indicativeFromVehicle;need.append(row('Berekend uit de auto (indicatie)',ind&&ind.value!=null?kwh(ind.value):'niet te berekenen','muted'),el('small',nice(ind?ind.reason:'')));
    need.append(el('h2','Advies'),el('div',olabel,'kpi '+ocls),el('small',nice(a.reason)));
    const ses=el('section');ses.append(el('h2','Sessies van 30 en 40 kWh'),...sessions(sn));
    const ch=el('section',null,'wide');ch.append(el('h2','Prijzen en laadplanning'));
    const seg=el('div',null,'seg');for(const k of Object.keys(a.sessions||{})){const b=el('button',k+' kWh');b.className=k===state.session?'on':'';b.onclick=()=>{state.session=k;render(state.data,state.st);};seg.append(b);}
    const box=el('div');box.id='chart1';const tip=el('div','Tik op een balk voor details.','tip muted');tip.id='tip1';ch.append(seg,box,tip);
    const cmpPlans=el('section',null,'wide');cmpPlans.append(el('h2','Laadplannen vergelijken'),...compare(st?.latest?.chargingPlan));
    fill('t-laden',veh,need,ses,cmpPlans,ch);priceChart($('chart1'),sn,'tip1',state.session);
    // ---- Prognose
    const pb=el('section',null,'wide');pb.append(el('h2','Stroomprijzen: bevestigd en verwacht'));const box2=el('div');box2.id='chart2';const tip2=el('div','Tik op een balk voor details.','tip muted');tip2.id='tip2';
    const pr=sn.prices;pb.append(box2,tip2,row('Bevestigde uren',String((pr.knownHours||[]).length)),row('Verwachte uren',String((pr.forecastHours||[]).length)+' · horizon '+pr.horizonHours+' uur'),el('small',pr.explanation||''),...(pr.forecastNotes||[]).map(n=>el('small',n)),
      el('small','Verwachtingen zijn onzeker en staan gestreept met een bandbreedte; alleen bevestigde tarieven zijn zeker.'));
    const W=d.weather||{},ws=el('section',null,'wide'),gw=n=>ok(n)?n.toFixed(1).replace('.',',')+' GW':'—',lvl=(n,u)=>!ok(n)||!ok(u)||u<=0?'':n>=u*1.25?'meer dan gewoonlijk':n<=u*.75?'minder dan gewoonlijk':'ongeveer gewoon';
    ws.append(el('h2','Verwachte wind en zon'));
    if(!W.enabled)ws.append(el('p','Uitgezet in de app-opties (weather_forecast).','muted'));
    else if(!W.available)ws.append(el('p',W.error?'Niet beschikbaar: '+W.error+'. De prijsverwachting werkt zonder weer.':'Wordt kort na de start opgehaald.','muted'));
    else{ws.append(...W.days.map(x=>row(new Date(x.day+'T12:00:00Z').toLocaleDateString('nl-NL',{weekday:'short',day:'numeric',month:'short',timeZone:'Europe/Amsterdam'}),'wind '+gw(x.windGw)+' · zon '+gw(x.solarGw))),...W.days.slice(0,3).map(x=>el('small',new Date(x.day+'T12:00:00Z').toLocaleDateString('nl-NL',{weekday:'long',timeZone:'Europe/Amsterdam'})+': '+lvl(x.windGw,W.usual.windGw)+' wind, '+lvl(x.solarGw,W.usual.solarGw)+' zon')),
      el('small','Daggemiddelden, globaal geschat voor Nederland. '+(pr.forecastMethod==='weer'?'Dit telt nu mee in de prijsverwachting.':'Dit telt nu nog niet mee in de prijsverwachting; zie Leren.')+' Opgehaald '+when(W.fetchedAt)+'.'+(W.error?' Laatste poging mislukt: '+W.error+'.':'')));
      const by=el('small'),lk=(t,u)=>{const n=el('a',t);n.href=u;n.target='_blank';n.rel='noopener noreferrer';n.style.color='inherit';return n;};by.append(lk('Weather data by Open-Meteo.com','https://open-meteo.com/'),document.createTextNode(' ('),lk('CC BY 4.0','https://creativecommons.org/licenses/by/4.0/'),document.createTextNode('), omgerekend naar wind- en zonvermogen.'));ws.append(by);}
    const bs=el('section',null,'wide');bs.append(el('h2','Jaarbudget tegenover werkelijke en verwachte kosten'));
    if(bu&&bu.status==='ok'){const s=bu.summary,b3=el('div');b3.id='chart3';bs.append(b3,row('Werkelijk tot nu / budget',euro(s.ytdActualEur)+' / '+euro(s.ytdBudgetEur)),row('Afwijking tot nu',(s.ytdDeviationEur>=0?'+':'')+euro(s.ytdDeviationEur),(s.level==='unknown'||s.level==='indicative')?'grey':s.ytdDeviationEur>0?'warn':'good'),
      row('Verwachte jaarkosten',euro(s.expectedYearEur)+(s.expectedYearRangeEur?' ('+euro(s.expectedYearRangeEur[0])+' – '+euro(s.expectedYearRangeEur[1])+')':'')),row('Benodigd termijnbedrag',euro(s.requiredAverageInstallmentEur)+(ok(s.currentAdvanceEur)?' · huidig voorschot '+euro(s.currentAdvanceEur):'')),el('small',s.installment.text),el('small','Seizoensverdeling: '+bu.profile.label));
      const MN=['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'],head=el('div',null,'mrow');head.append(el('span','mnd'),el('span','budget'),el('span','werkelijk'),el('span','cum. afw.'));
      bs.append(det('Per maand',head,...bu.rows.map(r=>{const x=el('div',null,'mrow');x.append(el('span',MN[Number(r.month.slice(5))-1]+' '+r.month.slice(2,4)),el('span',euro(r.budgetEur)),el('span',r.status==='actual'?euro(r.actualEur):r.status==='current'?(ok(r.projectedEur)?'≈ '+euro(r.projectedEur):'lopend'):r.status==='missing'?'ontbreekt':r.status==='other_contract'?'ander contract':'—'),el('span',r.status==='actual'?(r.cumulativeDeviationEur>=0?'+':'')+euro(r.cumulativeDeviationEur):'—'));return x;}),...bu.warnings.map(w=>el('small',w)),...bu.notes.map(w=>el('small',w))));
    }else bs.append(el('p',bu&&bu.reason||'Niet beschikbaar.','muted'));
    const ycs=el('section',null,'wide');ycs.append(el('h2','Vergelijking met vorig jaar'));const YC=d.yearComparison;
    if(!YC||!YC.comparison)ycs.append(el('p',YC&&(YC.errors||[]).length?'Niet beschikbaar: '+YC.errors.join('; '):'Wordt kort na de start berekend uit de statistieken.','muted'));
    else{const fy=n=>n==null?'—':new Intl.NumberFormat('nl-NL',{maximumFractionDigits:1}).format(n),NM={gridImportKwh:'Stroom afname',gridExportKwh:'Teruglevering',practiceImportKwh:'Praktijkruimte (apart)',gasM3:'Gas'};
      ycs.append(...(YC.advice||[]).map(a=>el('p',a.text+' ('+a.basis+')',a.severity==='watch'?'warn':'')),...((YC.advice||[]).length?[]:[el('small','Geen opvallend verschil met dezelfde periode vorig jaar, of nog te weinig vergelijkbare uren.')]));
      for(const [k,ch] of Object.entries(YC.comparison.channels)){ycs.append(det(NM[k]||k,...(ch.available?ch.periods.map(p=>p.status==='ok'?row(p.label+(p.partial?' (gedeeltelijk)':''),(p.partial?'gedeeltelijke som, ':'')+(p.diffValue>0?'+':'')+fy(p.diffValue)+' '+ch.unit+(p.diffPct==null?'':' ('+(p.diffPct>0?'+':'')+fy(p.diffPct)+'%)')+' · nu '+fy(p.currentValue)+' / vorig jaar '+fy(p.previousValue)+' · '+p.comparedHours+' van '+p.elapsedHours+' uur vergeleken'+(p.outdoor?' · buiten '+fy(p.outdoor.current)+' °C / vorig jaar '+fy(p.outdoor.previous)+' °C':'')+(p.weather&&p.weather.status==='ok'?' · gecorrigeerd voor de buitentemperatuur '+(p.weather.adjustedDiffPct>0?'+':'')+fy(p.weather.adjustedDiffPct)+'%':''),p.partial?'warn':''):row(p.label,'onvoldoende gegevens: '+p.reason,'warn')):[el('small',ch.reason||'Niet beschikbaar.')])));}
      ycs.append(el('small','Water: '+YC.comparison.water.reason+'. Alleen uren die in beide periodes bekend zijn tellen mee; ontbrekende metingen blijven onbekend. Berekend '+when(YC.at)+'.'),el('small','Alleen advies: er wordt niets automatisch bediend.'));}
    const co=el('section');co.append(el('h2','Kostenprognose (bestaande Energy Agent)'));const mf=st?.latest?.monthForecast,c=st?.latest?.costs||{};
    co.append(row('Kosten deze maand',euro(c.knownMonthly??c.electricityMonth)),row('Prognose einde maand',mf&&ok(mf.monthlyForecast)?euro(mf.monthlyForecast):'nog niet beschikbaar'),...(Array.isArray(mf?.accuracy)&&mf.accuracy.length?mf.accuracy.slice(-3).reverse().map(e=>row('Prognose '+e.month,ok(e.actualEur)?euro(e.forecastEur)+' vs '+euro(e.actualEur):euro(e.forecastEur)+' · wacht op maandeinde')):[row('Eerdere prognoses','nog geen vastgelegd')]));
    fill('t-prognose',pb,ws,bs,ycs,co);priceChart($('chart2'),sn,'tip2',state.session);if(bu&&bu.status==='ok')budgetChart($('chart3'),bu);
    // ---- Leren
    const L=d.learning,lr=el('section');lr.append(el('h2','Voorspelkwaliteit'),row('Beoordeelde adviezen',String(L.evaluatedDecisions)),row('Gemiddelde afwijking',ok(L.meanAbsErrorEurKwh)?eur3(L.meanAbsErrorEurKwh)+' €/kWh':'—'),row('Gemiddelde bias',ok(L.meanBiasEurKwh)?eur3(L.meanBiasEurKwh)+' €/kWh':'—'),row('Binnen bandbreedte',ok(L.meanWithinBand)?Math.round(L.meanWithinBand*100)+'%':'—'),
      row('Backtest tegen eenvoudige baseline',L.backtest?(L.backtest.status==='ok'?L.backtest.verdict+' · '+L.backtest.folds+' dagen':nice(L.backtest.verdict||L.backtest.status)):'—'),el('small',L.note));
    const PL=L.prices,pl=el('section'),MNL={profiel:'gewoon uurpatroon',niveau:'uurpatroon + recent prijsniveau',weer:'uurpatroon + prijsniveau + wind en zon'},ct=n=>ok(n)?(n*100).toFixed(1).replace('.',',')+' ct':'—';
    pl.append(el('h2','Leert de prijsverwachting?'));
    if(!PL)pl.append(el('p','Nog niet berekend.','muted'));
    else{pl.append(row('Nu gebruikt',MNL[PL.usedNow||'profiel'],PL.usedNow&&PL.usedNow!=='profiel'?'good':'grey'),...['profiel','niveau','weer'].map(k=>row('Gemiddelde fout · '+MNL[k],PL.stats[k]?ct(PL.stats[k].maeEurKwh)+' per kWh':'te weinig meetdagen')),
      el('small','Prijsniveau: '+PL.comparisons.niveau.reason+'. Wind en zon: '+PL.comparisons.weer.reason+'.'),...(PL.effect?[row('Geleerd: 1 GW extra wind',ct(PL.effect.windEurPerGw)+' per kWh'),row('Geleerd: 1 GW extra zon',ct(PL.effect.solarEurPerGw)+' per kWh')]:[]),
      det('Per dag',...PL.daily.map(x=>{const m=x.methods[PL.method]||x.methods.profiel;return row(x.day,'werkelijk '+ct(x.actualEurKwh)+' · verwacht '+ct(x.actualEurKwh+m.biasEurKwh)+' · fout '+ct(m.maeEurKwh));})),
      el('small','Elke dag nagerekend met alleen gegevens van vóór die dag. Een uitgebreidere methode wordt pas gebruikt als de fout aantoonbaar kleiner is.'));}
    const DL=st?.latest?.monthForecast?.learning||{},dl=el('section');dl.append(el('h2','Dagkosten stroom: voorspelfout'),...(DL.evaluatedDays?[row('Gemiddelde fout per dag',euro(DL.meanAbsErrorEur)+' · '+DL.evaluatedDays+' dagen'),
      row('Weekdagpatroon',DL.method==='weekday'?'gebruikt ('+euro(DL.weekdayMaeEur)+' tegenover '+euro(DL.baseMaeEur)+')':DL.comparedDays<DL.minCompareDays?'nog niet beoordeeld ('+DL.comparedDays+' van '+DL.minCompareDays+' dagen)':'niet aantoonbaar beter'),
      ...DL.days.slice().reverse().map(x=>row(x.date,'verwacht '+euro(x.predictedEur)+' · werkelijk '+euro(x.actualEur)+' · fout '+(x.errorEur>0?'+':'')+euro(x.errorEur))),
      el('small','Achteraf nagerekend met alleen de dagen ervoor. Gas telt niet mee.')]:[el('p','Nog te weinig volledige dagen om fouten te meten.','muted')]));
    const sv=st?.savings||{},cmp=sv.comparison||null,bsv=el('section');bsv.append(el('h2','Besparingen'),row('Voorspeld tegenover gemeten',cmp?cmp.conclusion:'niet vast te stellen',cmp?.status==='supported'?'':'grey'),
      ...(cmp?.sessions?[row('Voorspelde besparing',euro(cmp.predictedSavingEur)+' over '+cmp.sessions+' sessie(s)'),row('Gemeten besparing',euro(cmp.measuredSavingEur)),row('Werkelijke kosten',euro(cmp.actualCostEur)),row('Referentie: direct laden',euro(cmp.referenceCostEur))]:[]),row('Geschat achteraf',euro(sv.estimatedRealisedEur)+(sv.estimatedCount?' over '+sv.estimatedCount+' sessie(s)':'')),row('Kans volgens laatste plan',euro(sv.latestSimulatedOpportunityEur)+' (simulatie)'),
      ...Object.entries(cmp?.excluded||{}).map(([reason,count])=>el('small','Niet meegeteld in de vergelijking: '+count+'× '+reason+'. '+(cmp.explanations?.[reason]||''))),...(cmp?[el('small',cmp.note)]:[]),
      el('small','Een schatting op kwartiermetingen is geen bewezen besparing. In de vergelijking tellen alleen gevolgde, achteraf beoordeelde sessies.'));
    const ad=el('section',null,'wide');ad.append(el('h2','Eerdere adviezen'),el('ul',null));
    const ul=ad.lastChild;(d.decisions.length?d.decisions:[null]).forEach(x=>{const li=el('li');if(!x)li.append(el('span','Nog geen vastgelegde adviezen.','muted'));else li.append(el('b',when(x.at)+' · '+((OUT[x.outcome]||[x.outcome])[0])),el('small',nice(x.reason)),el('small',x.evaluated?'achteraf beoordeeld':'nog niet beoordeeld'));ul.append(li);});
    fill('t-leren',pl,lr,dl,bsv,ad);
    // ---- Beheer
    const src=el('section');src.append(el('h2','Gegevensbronnen'),...m.sources.map(x=>row(x.label,x.configured?x.entity:'niet ingesteld',x.configured?'ent':'warn')));
    const ses2=el('section');ses2.append(el('h2','Sensorconfiguratie'),el('small','Automatisch herkend of handmatig gekoppeld. Een handmatige koppeling (vehicle_entities_json) gaat voor.'));
    for(const [r,v] of Object.entries(m.sensors.roles)){const ch2=v.chosen;ses2.append(row(v.label,ch2?ch2.entity.split('.')[1]:(v.ambiguous?'dubbelzinnig':'niet gevonden'),ch2?(ch2.confidence==='hoog'?'good ent':'ent'):'warn'));}
    ses2.append(det('Details en alternatieven',...Object.entries(m.sensors.roles).filter(([,v])=>v.chosen||v.alternatives.length).map(([r,v])=>{const d2=el('div');d2.append(el('b',v.label),el('small',v.chosen?v.chosen.entity+' · zekerheid '+v.chosen.confidence+' · '+v.chosen.reason+' · '+(m.sensors.source[r]||''):'geen keuze'),...(v.alternatives.length?[el('small','alternatieven: '+v.alternatives.join(', '))]:[]));return d2;}),...m.sensors.notes.map(n=>el('small',n)),...m.sensors.problems.map(n=>el('small',n,'bad'))));
    const hs=el('section');const H=m.history;hs.append(el('h2','Datahistorie'),row('Uren in de historie',String(H.hours)),row('Waarvan met prijs',String(H.priceHours)),row('Eerste / laatste uur',(H.firstHour?when(H.firstHour):'—')+' / '+(H.lastHour?when(H.lastHour):'—')),row('Maanden gemeten / geïmporteerd',H.monthsMeasured+' / '+H.monthsImported),row('Bewaartermijn',H.retentionDays+' dagen'));
    const im=H.import;hs.append(det('Import uit langetermijnstatistieken',...(im?[row('Laatste import',when(im.at)),...(im.inventory||[]).map(x=>row(x.label||x.role,x.available?'statistiek beschikbaar':'geen statistiek',x.available?'good':'warn')),im.price?row('Prijs: nieuwe uren / al aanwezig',(im.price.addedHours??'—')+' / '+(im.price.alreadyPresentHours??'—')):null,im.price&&im.price.reason?el('small',nice(im.price.reason)):null,...(im.skipped||[]).map(x=>el('small',x.entity+': '+x.reason,'warn')),...(im.errors||[]).map(x=>el('small',x,'bad'))]:[el('small','Nog niet uitgevoerd (start kort na het opstarten en daarna dagelijks).')])));
    const HU=m.historicalUsage;
    if(HU){const f=n=>n==null?'onbekend':new Intl.NumberFormat('nl-NL',{maximumFractionDigits:1}).format(n);
      hs.append(det('Eigen historie (referentie, '+HU.monthCount+' maanden'+(HU.origin==='statistieken'?', live uit HA-statistieken':HU.origin==='optie'?', uit app-optie':'')+')',...HU.notes.map(n=>el('small',n)),...(HU.statistics?[el('small','Statistieken energiehuis:* '+(HU.statistics.inventory||[]).map(i=>i.channel+': '+(i.available?'beschikbaar':'niet beschikbaar'+(i.reason?' ('+i.reason+')':''))).join(' · ')+((HU.statistics.errors||[]).length?' · fout: '+HU.statistics.errors.join('; '):''))]:[]),
        ...Object.entries(HU.totals).map(([k,t])=>row({gridImportKwh:'Netafname',gridExportKwh:'Teruglevering',practiceImportKwh:'Praktijkruimte afname',practiceExportKwh:'Praktijkruimte teruglevering',gasM3:'Gas'}[k]||k,f(t.value)+' '+(t.unit==='m3'?'m³':t.unit)+' · '+t.months+' mnd')),
        ...HU.rows.map(r=>row(r.month,'net '+f(r.gridImportKwh)+' kWh · gas '+f(r.gasM3)+' m³'+(r.complete?'':' · '+r.knownDays+'/'+r.daysInMonth+' dagen'),r.complete?'':'warn'))));}
    const dg=el('section');dg.append(el('h2','Diagnostiek'));const dp=m.diagnostics.price;
    if(dp){dg.append(row('Prijssensor',dp.health&&dp.health.ok?'actueel':nice(dp.health&&dp.health.reason),dp.health&&dp.health.ok?'good':'bad'),row('Bekende toekomstige prijzen',String(dp.details.parsed)+' ('+(dp.details.stepMinutes?dp.details.stepMinutes+' min':'—')+')'),row('Eerste prijs / laatste einde',when(dp.details.firstStart)+' / '+when(dp.details.lastEnd)),...dp.problems.map(p=>el('small',nice(p.uitleg),'warn')),
      det('Technische details van de prijssensor',row('Eenheid',String(dp.details.unit)),row('Attributen',dp.details.attributeKeys.join(', ')||'—'),row('Lijsten (aantal)',JSON.stringify(dp.details.lists)),row('Afgewezen',JSON.stringify(dp.details.rejected)),row('Schaal (gewoon/1e-7/MWh/cent)',[dp.details.scale.plain,dp.details.scale.e7,dp.details.scale.mwh,dp.details.scale.cent].join(' / ')),el('small','Voorbeeld: '+JSON.stringify(dp.details.sample).slice(0,300))));}
    (m.diagnostics.notices||[]).forEach(n=>dg.append(el('small',n,'warn')));
    (m.diagnostics.errors||[]).concat(d.errors||[]).forEach(e=>dg.append(el('small',e,'bad')));
    const fi=el('section',null,'wide');fi.append(el('h2','Openstaande praktijk- en reviewbevindingen'),el('small','Sluit niets af namens jou: alle bevindingen blijven open tot jij ze zelf afhandelt.'),el('ul',null));
    m.findings.forEach(f=>{const li=el('li'),dt=det(f.id+' · '+f.title,row('Prioriteit',f.priority),row('Technische teststatus',f.technical),row('Praktijkacceptatie',f.practice,'warn'),el('p',f.description),el('small','Testinstructie: '+f.testInstruction),el('small','Verwacht: '+f.expected),...(f.blocker?[el('small','Blokkade: '+f.blocker,'warn')]:[]),...(f.evidence.length?[el('small','Bewijs: '+f.evidence.join(', '))]:[]));dt.style.borderTop='0';li.append(dt);fi.lastChild.append(li);});
    const vi=el('section');vi.append(el('h2','Versie'),row('Energy Agent Beta',d.version),row('Kanaal',m.version.channel),row('Productie-app','ongewijzigd',''),row('Modus','alleen lezen en adviserend'),el('small','Bijgewerkt '+when(d.generatedAt)));
    fill('t-beheer',src,ses2,hs,dg,fi,vi);
    $('foot').textContent='Bijgewerkt '+when(d.generatedAt);
  }
  function show(tab){state.tab=tab;for(const t of ['overzicht','laden','prognose','leren','beheer']){$('t-'+t).className='tab'+(t===tab?' on':'');}document.querySelectorAll('nav button').forEach(b=>b.className=b.dataset.tab===tab?'on':'');history.replaceState(null,'','#'+tab);window.scrollTo(0,0);}
  document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>show(b.dataset.tab));
  async function refresh(){
    try{const [b,s]=await Promise.all([fetch('beta',{cache:'no-store',credentials:'same-origin'}),fetch('status',{cache:'no-store',credentials:'same-origin'})]);if(!b.ok)throw Error('HTTP '+b.status);const d=await b.json(),st=s.ok?await s.json():null;state.st=st;render(d,st);$('notice').textContent='';}
    catch(e){$('state').textContent='Niet bereikbaar';$('notice').textContent=e.message;}
  }
  const h=location.hash.slice(1);show(['overzicht','laden','prognose','leren','beheer'].includes(h)?h:'overzicht');refresh();setInterval(refresh,30000);
}
const ICON={overzicht:'<path d="M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-3H4z"/>',laden:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',prognose:'<path d="M4 19V9m5 10V5m5 14v-7m5 7V3"/><path d="M3 21h18"/>',leren:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',beheer:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'};
const TABS=[['overzicht','Overzicht'],['laden','Slim laden'],['prognose','Prognose'],['leren','Leren'],['beheer','Beheer']];
const page='<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="color-scheme" content="dark"><meta name="apple-mobile-web-app-capable" content="yes"><title>Energy Agent Beta</title><style>'+style+'</style></head><body>'+
  '<header><h1>Energy Agent <span class="beta pill">BETA</span></h1><span id="state" class="pill">Laden…</span></header><main><p id="notice" class="bad wide" role="status"></p>'+
  TABS.map(([k])=>`<div id="t-${k}" class="tab"></div>`).join('')+'<small id="foot" class="wide"></small></main>'+
  '<nav aria-label="Hoofdnavigatie">'+TABS.map(([k,l])=>`<button type="button" data-tab="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>${l}</button>`).join('')+'</nav><script>('+client.toString()+')()</script></body></html>';
module.exports={page};
