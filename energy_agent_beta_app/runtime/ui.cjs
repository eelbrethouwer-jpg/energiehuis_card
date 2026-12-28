'use strict';
// Mobiele Agent-pagina (Ingress en loopback). Alle gegevens gaan via textContent; geen HTML uit data.
const style=`
:root{--bg:#061520;--card:#0e2734;--line:#1f4b58;--text:#eaf7f5;--muted:#93bdb8;--good:#5fe0ad;--warn:#ffcf73;--bad:#ff8d80}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(1200px 500px at 50% -200px,#10394a,var(--bg));color:var(--text);font:16px/1.45 system-ui,-apple-system,sans-serif}
main{max-width:1080px;margin:auto;padding:16px 14px calc(32px + env(safe-area-inset-bottom));display:grid;gap:12px;grid-template-columns:1fr}
@media(min-width:760px){main{grid-template-columns:1fr 1fr;padding:24px}.wide{grid-column:1/-1}}
header{display:flex;justify-content:space-between;align-items:center;gap:8px}h1{font-size:1.4rem;margin:0}h2{font-size:.78rem;letter-spacing:.09em;text-transform:uppercase;color:var(--muted);margin:0 0 10px;font-weight:600}
section{background:linear-gradient(180deg,#112e3c,var(--card));border:1px solid var(--line);border-radius:18px;padding:16px;min-width:0}
.pill{border-radius:99px;padding:5px 12px;font-size:.82rem;font-weight:700;border:1px solid var(--line);white-space:nowrap}
.good{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}.muted,small{color:var(--muted);font-size:.85rem}
.big{font-size:2rem;font-weight:750;line-height:1.1;font-variant-numeric:tabular-nums}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}@media(max-width:420px){.grid{grid-template-columns:1fr 1fr}}
.stat{border:1px solid var(--line);border-radius:12px;padding:10px}.stat b{display:block;font-size:1.15rem;font-variant-numeric:tabular-nums}
.bar{height:10px;border-radius:9px;background:#08202b;overflow:hidden;margin:10px 0}.bar i{display:block;height:100%;background:var(--good)}
ul{list-style:none;margin:0;padding:0}li{border-top:1px solid var(--line);padding:11px 0;overflow-wrap:anywhere}li:first-child{border-top:0;padding-top:0}li b{display:block}
.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}button{font:inherit;min-height:44px;padding:8px 16px;border-radius:12px;border:1px solid var(--line);background:#12384a;color:var(--text);cursor:pointer}button:first-child{border-color:var(--good)}
svg{width:100%;height:96px;display:block}li small{display:block}p:empty{display:none}`;

function client(){
  const $=id=>document.getElementById(id);
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const ok=Number.isFinite;
  const euro=n=>ok(n)?new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format(n):'—';
  const num=(n,unit,digits=0)=>ok(n)?new Intl.NumberFormat('nl-NL',{maximumFractionDigits:digits}).format(n)+' '+unit:'—';
  const when=s=>s?new Date(s).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',weekday:'short',hour:'2-digit',minute:'2-digit'}):'—';
  const fill=(id,...nodes)=>$(id).replaceChildren(...nodes.filter(Boolean));
  const list=(id,rows,render,empty)=>fill(id,...(rows.length?rows.map(row=>{const li=el('li');li.append(...render(row).filter(Boolean));return li;}):[el('li',empty,'muted')]));
  const stat=(label,value)=>{const d=el('div',null,'stat');d.append(el('small',label),el('b',value));return d;};
  const sources={net:'Net',solar:'Zon',charger:'Laadpaal',practice:'Praktijk',house:'Huis',price:'Stroomprijs',gasToday:'Gas vandaag',electricityCostToday:'Stroomkosten vandaag',electricityCostMonth:'Stroomkosten maand',electricityCostYear:'Stroomkosten jaar'};
  const unchanged=readings=>{
    const old=Object.entries(readings||{}).filter(([,r])=>r?.lastChanged);
    if(!old.length)return null;
    const n=el('small','Geldig, laatste wijziging: '+old.map(([k,r])=>(sources[k]||k)+' '+when(r.lastChanged)).join(' · '));n.style.gridColumn='1/-1';return n;
  };
  // Eén regel per laadplan: kosten, wanneer klaar ten opzichte van vertrek, en de zonnestroom.
  function plans(s){
    const ul=el('ul');
    for(const p of s.comparison||[]){
      const li=el('li');
      if(!p.available){li.append(el('span',p.label),el('small',p.reason));ul.append(li);continue;}
      const h=Math.floor(p.marginMinutes/60);
      li.append(el('span',p.label+' · '+euro(p.costEur)+(p.chosen?' · laagste kosten':''),p.chosen?'good':''),el('small','Klaar '+when(p.readyAt)+', '+h+' u '+(p.marginMinutes-h*60)+' min vóór vertrek · zon '+num(p.solarKwh,'kWh',1)),el('small',p.blocks.map(b=>when(b.start)+' – '+when(b.end)).join(', ')));
      ul.append(li);
    }
    return ul;
  }
  const reviews={open:'Wacht op beoordeling',approved:'Goedgekeurd (alleen vastgelegd)',rejected:'Afgewezen',later:'Later bekijken',expired:'Verlopen',superseded:'Vervangen'};

  function bars(id,values,label){
    const ns='http://www.w3.org/2000/svg',known=(values||[]).filter(ok);
    if(!known.length)return fill(id,el('p','Nog te weinig historie.','muted'));
    const svg=document.createElementNS(ns,'svg'),max=Math.max(...known,1);
    svg.setAttribute('viewBox','0 0 240 96');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('role','img');svg.setAttribute('aria-label',label);
    values.forEach((v,i)=>{const r=document.createElementNS(ns,'rect'),h=ok(v)?Math.max(1,v/max*92):1;r.setAttribute('x',i*10+1);r.setAttribute('width',8);r.setAttribute('y',96-h);r.setAttribute('height',h);r.setAttribute('rx',2);r.setAttribute('fill',ok(v)?'#5fe0ad':'#1f4b58');svg.append(r);});
    fill(id,svg,el('small','0 – 23 uur · hoogste '+num(max,'W')));
  }
  // Voorspeld, gemeten en referentie over dezelfde sessies.
  function comparison(c){
    if(!c)return [el('p','Aangetoonde besparing: nog onbekend.')];
    const out=[el('p',c.conclusion,c.status==='supported'?'good':c.status==='insufficient_data'?'muted':'warn')];
    if(c.sessions)out.push(el('p','Voorspeld '+euro(c.predictedSavingEur)+' · gemeten '+euro(c.measuredSavingEur)+' over '+c.sessions+' vergelijkbare sessie(s)'),el('p','Kosten '+euro(c.actualCostEur)+' · direct laden (referentie) '+euro(c.referenceCostEur)));
    const skipped=Object.entries(c.excluded||{});
    for(const [reason,count] of skipped){const line=el('small','Niet meegeteld: '+count+'× '+reason+'. '+(c.explanations?.[reason]||''));line.style.display='block';out.push(line);}
    out.push(el('small',c.note+' '));
    return out;
  }
  async function review(id,choice,version){
    try{
      const r=await fetch('approvals',{method:'POST',headers:{'content-type':'application/json','x-energy-agent':'review'},body:JSON.stringify({id,choice,version})});
      if(!r.ok)throw Error((await r.json()).error||r.status);
    }catch(error){
      const changed=/superseded|changed|expired|version/i.test(error.message);
      await refresh();
      $('notice').textContent=changed?'Dit voorstel is ondertussen gewijzigd of verlopen. Bekijk het actuele voorstel.':'Beoordelen mislukt: '+error.message;
      return;
    }
    refresh();
  }
  function render(d){
    const latest=d.latest||{},power=latest.powerW||{},forecast=latest.monthForecast||{},costs=latest.costs||{},plan=latest.chargingPlan||{},patterns=latest.patterns||{};
    const health=d.health?.state;
    const state={healthy:['Actief','good'],degraded:['Actief, met haperingen','warn'],failing:['Storing','bad'],paused:['Gepauzeerd','warn'],offline:['Geen actuele heartbeat','bad']}[health]||['Onbekend','warn'];
    $('state').textContent=state[0];$('state').className='pill '+state[1];
    $('notice').textContent=d.agent?.error?'Laatste fout: '+d.agent.error:'';
    const status={on_track:['Op koers','good'],at_risk:['Onder druk','warn'],over_target:['Boven doel','bad'],unknown:['Nog niet te bepalen','muted']}[forecast.status||'unknown'];
    // Zonder genoeg dagkosten valt de pagina terug op de lineaire indicatie van de basisanalyse.
    const linear=latest.forecast?.monthlyForecast;
    const shown=ok(forecast.monthlyForecast)?forecast.monthlyForecast:ok(linear)?linear:costs.knownMonthly;
    const basis=ok(forecast.monthlyForecast)?'Prognose deze maand':ok(linear)?'Ruwe indicatie deze maand (lineair doorgetrokken)':'Gemeten tot nu toe (nog geen prognose)';
    const goal=[el('div',euro(shown),'big'),el('div',basis,'muted'),el('div',status[0]+' · doel '+euro(costs.targetEur),status[1])];
    if(ok(shown)&&costs.targetEur){const bar=el('div',null,'bar'),i=el('i');i.style.width=Math.min(100,Math.max(0,shown/costs.targetEur*100))+'%';if(shown>costs.targetEur)i.style.background='#ff8d80';bar.append(i);goal.push(bar);}
    if(forecast.rangeEur)goal.push(el('small','Bandbreedte '+euro(forecast.rangeEur[0])+' – '+euro(forecast.rangeEur[1])));
    if(forecast.quality==='lower_bound')goal.push(el('small','Ondergrens: gaskosten ontbreken.','warn'));
    fill('goal',...goal);
    const learning=forecast.learning||{};
    fill('learning',...(learning.evaluatedDays?[el('div',euro(learning.meanAbsErrorEur),'big'),el('div','Gemiddelde fout per dag (stroomkosten), laatste '+learning.evaluatedDays+' nagerekende dag(en)','muted'),
      el('p',learning.method==='weekday'?'Weekdagpatroon wordt gebruikt: gemiddelde fout '+euro(learning.weekdayMaeEur)+' tegenover '+euro(learning.baseMaeEur)+' zonder.':learning.comparedDays<learning.minCompareDays?'Weekdagpatroon nog niet beoordeeld: '+learning.comparedDays+' van '+learning.minCompareDays+' vergelijkbare dagen.':'Weekdagpatroon niet gebruikt: niet aantoonbaar beter dan de dagmediaan.'),
      ...learning.days.slice().reverse().map(x=>el('div',x.date+' · verwacht '+euro(x.predictedEur)+' · werkelijk '+euro(x.actualEur)+' · fout '+(x.errorEur>0?'+':'')+euro(x.errorEur),'muted')),
      el('small','Achteraf nagerekend met alleen de dagen ervoor. Gas telt niet mee.')]:[el('p','Nog te weinig volledige dagen om fouten te meten.','muted')]));
    fill('now',stat('Net',num(power.net,'W')),stat('Zon',num(power.solar,'W')),stat('Laadpaal',num(power.charger,'W')),stat('Praktijk',num(power.practice,'W')),unchanged(latest.readings));

    if(plan.status==='ready'){
      const rows=plan.sessions.map(s=>{const li=el('li');
        if(!s.feasible){li.append(el('b',s.kwh+' kWh'),el('span','Niet haalbaar binnen de bekende prijzen: '+num(s.shortfallKwh,'kWh tekort',1),'warn'));return li;}
        li.append(el('b',s.kwh+' kWh · '+euro(s.costEur)),el('span',s.blocks.map(b=>when(b.start)+' – '+when(b.end)).join(', ')),el('div','Direct laden: '+euro(s.directCostEur)+' · verschil '+euro(s.savingEur)+' (simulatie)','muted'),el('small','Plannen vergeleken (simulatie):'),plans(s));return li;});
      const ul=el('ul');ul.append(...rows);
      fill('plan',el('p','Vertrek '+when(plan.departAt)+(plan.completeHorizon?'':' · prijzen bekend tot '+when(plan.pricesKnownUntil)),plan.completeHorizon?'muted':'warn'),ul,el('small',plan.assumptions.join(' ')));
    }else fill('plan',el('p',plan.reason||'Laadplanning staat uit. Zet hem aan in de app-opties.','muted'));

    list('advice',(d.advice||[]).slice().reverse(),a=>{
      const parts=[el('b',a.title||'Advies'),el('span',a.reason||''),el('div',a.action||'','muted'),el('small',reviews[a.review]||'')];
      if(d.approvalsEnabled&&(a.review==='open'||a.review==='later')){const box=el('div',null,'actions');
        for(const [choice,label] of [['approved','Goedkeuren'],['rejected','Afwijzen'],['later','Later']]){const b=el('button',label);b.type='button';b.onclick=()=>review(a.id,choice,a.version);box.append(b);}
        parts.push(box);}
      return parts;},'Geen openstaande voorstellen.');
    bars('profile',patterns.houseProfile,'Gebruikelijk huisverbruik per uur');
    bars('solar',patterns.solar?.hours?.map(h=>h.surplusW),'Gebruikelijk zonneoverschot per uur');
    const practice=patterns.practice||{};
    fill('practice',...(practice.averageKwhPerDay!=null?[el('div',num(practice.averageKwhPerDay,'kWh',1),'big'),el('div','Gemiddeld per dag, laatste gemeten dagen','muted'),ok(practice.changeFraction)?el('div',(practice.changeFraction>=0?'+':'')+Math.round(practice.changeFraction*100)+'% t.o.v. de week ervoor',practice.changeFraction>0.1?'warn':'good'):null,el('small','Nachtverbruik '+num(practice.nightStandbyW,'W')+' · gaten in een dag naar rato geschat')]:[el('p','Nog te weinig meetdagen voor de praktijkmeter.','muted')]));
    const s=d.savings||{};
    fill('evaluation',el('p','Kans volgens laatste plan: '+euro(s.latestSimulatedOpportunityEur)+' (simulatie)'),el('p','Geschat achteraf: '+euro(s.estimatedRealisedEur)+(s.estimatedCount?' over '+s.estimatedCount+' sessie(s), op kwartiermetingen':'')),...comparison(s.comparison),el('small','Een schatting is geen bewijs.'));
    const followed={yes:'gevolgd',partly:'deels gevolgd',no:'niet gevolgd',not_charged:'niet geladen',unknown:'onbekend'};
    list('outcomes',(d.outcomes||[]).slice().reverse(),o=>[el('b',when(o.departAt)+' · '+(followed[o.followed]||o.followed)),el('span',o.reason||(o.dataComplete===false?'minstens ':'')+num(o.chargedKwh,'kWh',1)+(ok(o.actualCostEur)?' · ongeveer '+euro(o.actualCostEur):'')),ok(o.predictedSavingEur)&&ok(o.estimatedDifferenceEur)?el('small','Verschil met direct laden: voorspeld '+euro(o.predictedSavingEur)+' · gemeten '+euro(o.estimatedDifferenceEur)):null,o.notCounted?el('small','Telt niet mee in de vergelijking: '+o.notCounted.reason+'. '+o.notCounted.explanation):null],'Nog geen beoordeelde laadplannen.');
    list('activities',(d.activities||[]).slice(-8).reverse(),x=>[el('span',when(x.at)+' · '+(x.kind==='data_quality'?'Gegevens '+x.source+': '+x.reason:x.kind==='expensive_import'?'Dure netafname':x.kind==='unused_solar'?'Onbenutte zonnestroom':x.kind==='balance_mismatch'?'Vermogensbalans klopt niet':x.kind))],'Geen bijzonderheden.');
    list('permissions',d.permissions||[],p=>[el('span',p.description||p.name),el('small',p.allowed?'Toegestaan':'Geblokkeerd',p.allowed?'good':'bad')],'Niet beschikbaar.');
    $('foot').textContent='Heartbeat '+when(d.agent?.heartbeat)+' · laatste analyse '+when(d.agent?.lastAnalysis);
  }
  async function refresh(){
    try{const r=await fetch('status',{cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error('HTTP '+r.status);render(await r.json());}
    catch(error){$('state').textContent='Niet bereikbaar';$('state').className='pill bad';$('notice').textContent=error.message;}
  }
  refresh();setInterval(refresh,30000);
}

const card=(title,id,tag='div',cls='')=>`<section${cls?` class="${cls}"`:''}><h2>${title}</h2><${tag} id="${id}"${id==='now'?' class="grid"':''}></${tag}></section>`;
const page='<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="color-scheme" content="dark"><title>Energiehuis Energy Agent</title><style>'+style+'</style></head><body><main>'+
  '<header class="wide"><div><h1>Energy Agent</h1><small>Analyseert en adviseert. Bedient niets.</small></div><span id="state" class="pill">Laden…</span></header><p id="notice" class="wide bad" role="status"></p>'+
  card('Maanddoel','goal')+card('Nu','now')+card('Voorspelling leren','learning')+card('Cupra laadplanning','plan','div','wide')+card('Voorstellen','advice','ul','wide')+
  card('Gebruikelijk huisverbruik','profile')+card('Gebruikelijk zonneoverschot','solar')+card('Praktijkruimte','practice')+card('Besparing','evaluation')+
  card('Eerdere laadplannen','outcomes','ul')+card('Activiteiten','activities','ul')+card('Bevoegdheden','permissions','ul','wide')+
  '<small id="foot" class="wide"></small></main><script>('+client.toString()+')()</script></body></html>';
module.exports={page};
