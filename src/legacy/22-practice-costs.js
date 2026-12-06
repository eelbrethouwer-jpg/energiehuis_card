// Energiehuis 3.8 — Geld › Praktijkruimte: kosten van de praktijkruimte per dag, week, maand en jaar (alleen lezen).
// Bron: de bestaande praktijk-energieteller (praktijk_energie) en de dynamische prijssensor (prijs), per uur uit de
// Recorder-langetermijnstatistiek. Rekenregels in src/engines/practice-cost-engine.cjs. Geen servicecalls, geen opslag.
const EHPC_KINDS=Object.freeze([['day','Dag'],['week','Week'],['month','Maand'],['year','Jaar']]);
function ehPcMap(series){const m=new Map();for(const r of series||[])if(Number.isFinite(r.t)&&r.change!==null)m.set(Math.round(r.t/EH_PC_HOUR_MS)*EH_PC_HOUR_MS,r.change);return m;}
// Uur-kWh uit een tellerhistorie (fallback zonder langetermijnstatistiek): stand op elke uurgrens = laatste meting ervoor.
function ehPcEnergyFromStates(points,fromMs,toMs,lastMs){
 const list=(points||[]).filter(p=>Number.isFinite(p.t)&&Number.isFinite(p.v)).sort((a,b)=>a.t-b.t),out=new Map();
 if(!list.length)return out;
 let i=-1;const at=t=>{while(i+1<list.length&&list[i+1].t<=t)i++;return i>=0?list[i].v:null;};
 let prev=at(fromMs);
 for(let t=fromMs;t<toMs;t+=EH_PC_HOUR_MS){
  const e=t+EH_PC_HOUR_MS,next=e<=lastMs?at(e):null;
  if(prev!==null&&next!==null)out.set(t,next-prev);
  prev=next;
 }
 return out;
}
async function ehPcFetch(h,c,period){
 if(!c.praktijk_energie)throw new Error('Koppel de energieteller van de praktijkruimte (praktijk_energie) in de kaartconfiguratie.');
 if(!h?.states?.[c.praktijk_energie])throw new Error('De sensor '+c.praktijk_energie+' is niet gevonden in Home Assistant.');
 const f=eh3Factor(h,c.praktijk_energie,'energy');
 if(f===null)throw new Error('De praktijk-energieteller heeft geen eenheid in Wh of kWh.');
 if(typeof h.callWS!=='function')throw new Error('Geschiedenis is niet beschikbaar in deze weergave.');
 if(period.until<=period.from)return {energy:new Map(),prices:new Map(),energySource:null,priceSource:null};
 const pid=c.prijs&&h.states[c.prijs]?c.prijs:null;
 const stats=await eh3Fetch(h,[c.praktijk_energie,pid],period.from,period.until,['change','mean']);
 let energy=ehPcMap(eh3Series(stats,h,c.praktijk_energie,'energy','change')),energySource='statistiek';
 const prices=new Map();let priceSource=null;
 for(const r of (pid&&Array.isArray(stats?.[pid])?stats[pid]:[])){const t=ehStatTime(r.start),p=eh3PriceConvert(h,pid,r.mean);if(Number.isFinite(t)&&p!==null)prices.set(Math.round(t/EH_PC_HOUR_MS)*EH_PC_HOUR_MS,p);}
 if(prices.size)priceSource='statistiek';
 // Fallback: zonder langetermijnstatistiek de gewone toestandshistorie (zo ver als Recorder die bewaart).
 const needE=!energy.size,needP=pid&&!prices.size;
 if(needE||needP){
  const ids=[needE?c.praktijk_energie:null,needP?pid:null].filter(Boolean);
  const data=await h.callWS({type:'history/history_during_period',start_time:new Date(period.from-3*EH_PC_HOUR_MS).toISOString(),end_time:new Date(period.until).toISOString(),entity_ids:ids,include_start_time_state:true,minimal_response:false,no_attributes:true,significant_changes_only:false}).catch(()=>null);
  if(data&&needE){
   const pts=ehNumericHistory(data,c.praktijk_energie,h).map(p=>({t:p.t,v:p.v*f}));
   const cur=h.states[c.praktijk_energie],v=ehNum(cur?.state),t=Date.parse(cur?.last_updated||'');
   if(v!==null&&Number.isFinite(t)&&(!pts.length||t>pts[pts.length-1].t))pts.push({t,v:v*f});
   energy=ehPcEnergyFromStates(pts,period.from,period.until,Date.now());
   if(energy.size)energySource='historie';
  }
  if(data&&needP){
   const st=ehNumericHistory(data,pid,h).map(p=>({t:p.t,p:eh3PriceConvert(h,pid,p.v)}));
   const m=ehPcPricesFromStates(st,period.from,period.until);
   for(const [k,v] of m)prices.set(k,v);
   if(prices.size)priceSource='historie';
  }
 }
 return {energy,prices,energySource:energy.size?energySource:null,priceSource};
}
function ehPcTitle(p,now){
 const d=new Date(p.from),fmt=(x,o)=>new Date(x).toLocaleDateString('nl-NL',o).replace(/\./g,'');
 if(p.kind==='day')return p.offset===0?'Vandaag':p.offset===-1?'Gisteren':fmt(p.from,{weekday:'long',day:'numeric',month:'long',year:d.getFullYear()===now.getFullYear()?undefined:'numeric'});
 if(p.kind==='week'){const last=new Date(p.to-EH_PC_HOUR_MS);return (p.offset===0?'Deze week · ':p.offset===-1?'Vorige week · ':'')+fmt(p.from,{day:'numeric',month:'short'})+' – '+fmt(last,{day:'numeric',month:'short'});}
 if(p.kind==='month'){const s=fmt(p.from,{month:'long',year:'numeric'});return s.charAt(0).toUpperCase()+s.slice(1);}
 return String(d.getFullYear());
}
function ehPcBucketLabel(kind,t,short){
 const d=new Date(t);
 if(kind==='day')return short?String(d.getHours()):ehQtTime(t)+'–'+ehQtTime(t+EH_PC_HOUR_MS);
 if(kind==='year')return d.toLocaleDateString('nl-NL',{month:short?'narrow':'long'});
 if(kind==='week')return short?d.toLocaleDateString('nl-NL',{weekday:'short'}).replace(/\./g,''):d.toLocaleDateString('nl-NL',{weekday:'long',day:'numeric',month:'short'});
 return short?String(d.getDate()):d.toLocaleDateString('nl-NL',{weekday:'short',day:'numeric',month:'short'}).replace(/\./g,'');
}
function ehPcChart(p,res){
 const items=[],n=res.rows.length;
 res.rows.forEach((r,i)=>{
  const time=ehPcBucketLabel(p.kind,r.t,false);
  if(r.future||!r.hours)return;
  if(r.cost===null){items.push({i,miss:true,tip:{time,main:'Geen bedrag',sub:r.kwh===null?'Meting ontbreekt':'Prijs ontbreekt'}});return;}
  items.push({i,v:r.cost,cls:'ehqt-neutral',tip:{time,main:ehQtEur(r.cost)+(r.complete?'':' (deels)'),sub:ehFmt(r.kwh,2)+' kWh'+(r.pricedKwh>0?' · gem. '+ehQtPrice(r.cost/r.pricedKwh):'')}});
 });
 const vals=items.filter(x=>!x.miss).map(x=>x.v);
 if(!vals.length)return '';
 const avg=vals.reduce((a,v)=>a+v,0)/vals.length,unit=p.kind==='day'?'uur':p.kind==='year'?'maand':'dag';
 return ehQtDrawChart({key:'pc'+p.kind+p.from,n,first:0,items,lo:0,hi:Math.max(...vals),avg,fmt:ehQtEur,hiName:'hoogste',nowMs:-1,
  label:'Kosten praktijkruimte per '+unit+': totaal '+ehQtEur(res.cost)+', gemiddeld '+ehQtEur(avg)+' per '+unit,
  xEvery:p.kind==='day'?3:p.kind==='month'?5:1,xlabel:i=>ehPcBucketLabel(p.kind,res.rows[i].t,true),hint:'Tik op een '+unit+' voor kosten en kWh'});
}
function ehPcHtml(card){
 const c=card.config||{},now=new Date(),kind=card._ehPcKind||'month',off=Math.min(0,Number(card._ehPcOff)||0);
 const p=ehPcPeriod(kind,off,now);
 const pills=`<div class="insight-periods ehpc-kinds" role="group" aria-label="Periode">${EHPC_KINDS.map(([id,l])=>`<button type="button" data-ehpc-kind="${id}" aria-pressed="${kind===id}" class="${kind===id?'chosen':''}">${l}</button>`).join('')}</div>`;
 const nav=`<div class="ehpc-nav"><button type="button" data-ehpc-step="-1" aria-label="Vorige periode">‹</button><strong>${ehEsc(ehPcTitle(p,now))}</strong><button type="button" data-ehpc-step="1" aria-label="Volgende periode"${off>=0?' disabled':''}>›</button></div>`;
 const wrap=body=>`<section class="subsection ehqt ehpc" aria-label="Kosten praktijkruimte">${pills}${nav}${body}</section>`;
 if(!c.praktijk_energie)return wrap('<p class="subtle">Koppel eerst de energieteller van de praktijkruimte in de kaartconfiguratie, bijvoorbeeld <code>praktijk_energie: sensor.praktijkruimte_kwh_meter_energie_import</code>. Zonder die teller zijn er geen kosten te berekenen.</p>');
 const e=card._ehPc&&card._ehPc[kind+':'+off];
 if(!e||e.loading&&!e.energy)return wrap('<div class="energy-loading">Kosten ophalen…</div>');
 if(e.error)return wrap(`<p class="ehqt-warn">${ehEsc(e.error)}</p><button type="button" class="ehpc-retry" data-ehpc-retry="1">Opnieuw proberen</button>`);
 const res=ehPcCompute(p,e.energy,e.prices);
 if(res.kwh===null)return wrap('<p class="subtle">Voor deze periode is geen meting van de praktijkruimte beschikbaar. Home Assistant bewaart de uurstatistiek vanaf het moment dat de teller gekoppeld is.</p>');
 const tile=(k,v,sub)=>`<div class="ehqt-tile"><small>${ehEsc(k)}</small><strong>${ehEsc(v)}</strong><span>${ehEsc(sub)}</span></div>`;
 const partialCost=res.cost!==null&&!res.complete;
 const tiles=`<div class="ehqt-tiles">${tile('Kosten',(partialCost?'≥ ':'')+ehQtEur(res.cost),p.current?'tot nu':'hele periode')}${tile('Verbruik',ehFmt(res.kwh,res.kwh<10?2:1)+' kWh',res.unpricedKwh>0.005?ehFmt(res.unpricedKwh,2)+' kWh zonder prijs':'gemeten')}${tile(p.kind==='day'?'Gemiddelde prijs':'Gemiddeld per dag',p.kind==='day'?ehQtPrice(res.avgPrice):ehQtEur(res.perDay),p.kind==='day'?'per kWh':'gem. '+ehQtPrice(res.avgPrice)+'/kWh')}</div>`;
 const unit=p.kind==='day'?'uur':p.kind==='year'?'maand':'dag';
 const peak=res.peak&&res.rows.length>1?`<p class="subtle">Duurste ${unit}: ${ehEsc(ehPcBucketLabel(p.kind,res.peak.t,false))} · ${ehEsc(ehQtEur(res.peak.cost))} (${ehEsc(ehFmt(res.peak.kwh,2))} kWh).</p>`:'';
 const miss=res.complete?'':`<p class="ehqt-warn">${res.priced} van ${res.expected} uren met meting én prijs. ${res.missing?res.missing+' uur zonder meting. ':''}${res.bad?res.bad+' uur met tellerreset of onmogelijke waarde. ':''}${res.measured>res.priced?(res.measured-res.priced)+' uur zonder prijs. ':''}Ontbrekende uren worden niet geschat; het bedrag is daardoor een ondergrens.</p>`;
 const rows=res.rows.filter(r=>!r.future&&r.hours).map(r=>`<tr><td>${ehEsc(ehPcBucketLabel(p.kind,r.t,false))}</td><td>${r.kwh===null?'—':ehEsc(ehFmt(r.kwh,2))}</td><td>${ehEsc(ehQtEur(r.cost))}${r.cost!==null&&!r.complete?' <small>(deels)</small>':''}</td></tr>`).join('');
 const table=`<details class="ehqt-all"><summary>Per ${unit} (${res.rows.filter(r=>!r.future&&r.hours).length})</summary><table><thead><tr><th>${unit==='uur'?'Uur':unit==='dag'?'Dag':'Maand'}</th><th>kWh</th><th>Kosten</th></tr></thead><tbody>${rows}</tbody></table></details>`;
 const src=[e.energySource==='historie'?'meting uit de toestandshistorie (geen langetermijnstatistiek; zo ver als Recorder bewaart)':'',e.priceSource==='historie'?'prijzen uit de toestandshistorie':'',!e.priceSource?'geen prijzen gevonden voor '+(c.prijs||'de prijssensor'):''].filter(Boolean);
 const foot=`<p class="subtle">Kosten = kWh van de praktijk-submeter × dynamische uurprijs, per uur, t/m het laatste volle uur. Indicatief: zonder toerekening van eigen zonnestroom en zonder vaste kosten; de prijs bevat belasting en opslag alleen voor zover je prijssensor die meegeeft.${src.length?' Let op: '+ehEsc(src.join('; '))+'.':''}</p>`;
 return wrap(tiles+ehPcChart(p,res)+peak+miss+table+foot);
}
function ehPcCss(){
 return [
  '/* EHPC PRAKTIJK */',
  '.ehpc-nav{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:4px 0 10px}',
  '.ehpc-nav strong{font-size:15px;text-align:center;flex:1}',
  '.ehpc-nav button,.ehpc-retry{appearance:none;border:1px solid #6d99b53d;background:#0b2132;color:inherit;border-radius:12px;min-width:44px;min-height:44px;font:inherit;font-size:20px;cursor:pointer}',
  '.ehpc-retry{font-size:13px;padding:0 14px}',
  '.ehpc-nav button:disabled{opacity:.35;cursor:default}',
  '.ehpc-nav button:focus-visible,.ehpc-retry:focus-visible{outline:2px solid #38e8a1;outline-offset:2px}'
 ].join('\n');
}
(function ehPcInstall(){
 const P=EnergiehuisCard.prototype,previous=P._render,previousConfig=P.setConfig;
 P.setConfig=function(config){this._ehPc=null;return previousConfig.call(this,config);};
 P._render=function(){
  previous.call(this);
  const root=this.shadowRoot;
  if(!root)return;
  const style=root.querySelector('style');
  if(style&&!style.textContent.includes('/* EHPC PRAKTIJK */'))style.textContent+='\n'+ehPcCss();
  if(this._view==='costs'&&this._ehNvCur&&this._ehNvCur.seg==='practice')this._ehPcLoad();
  if(!this._ehPcEvents&&root.addEventListener){
   this._ehPcEvents=true;
   root.addEventListener('click',e=>{
    const k=e.target?.closest?.('[data-ehpc-kind]');
    if(k){this._ehPcKind=k.dataset.ehpcKind;this._ehPcOff=0;this._ehQtSel=null;this._schedule();return;}
    const s=e.target?.closest?.('[data-ehpc-step]');
    if(s&&!s.disabled){this._ehPcOff=Math.min(0,(Number(this._ehPcOff)||0)+Number(s.dataset.ehpcStep));this._ehQtSel=null;this._schedule();return;}
    if(e.target?.closest?.('[data-ehpc-retry]')){const key=(this._ehPcKind||'month')+':'+Math.min(0,Number(this._ehPcOff)||0);if(this._ehPc)delete this._ehPc[key];this._schedule();}
   });
  }
 };
 P._ehPcLoad=async function(){
  const c=this.config||{},h=this._hass;
  if(!c.praktijk_energie||!h)return;
  const kind=this._ehPcKind||'month',off=Math.min(0,Number(this._ehPcOff)||0),key=kind+':'+off;
  const p=ehPcPeriod(kind,off,new Date());
  this._ehPc=this._ehPc||{};
  const e=this._ehPc[key],ttl=p.current?5*60000:6*3600000;
  if(e&&(e.loading||(e.until===p.until&&Date.now()-e.at<(e.error?60000:ttl))))return;
  this._ehPc[key]={...(e&&e.until===p.until?e:{}),loading:true,at:Date.now(),until:p.until,error:null};
  try{
   const r=await ehPcFetch(h,c,p);
   this._ehPc[key]={loading:false,at:Date.now(),until:p.until,...r};
  }catch(err){
   this._ehPc[key]={loading:false,at:Date.now(),until:p.until,error:String(err&&err.message?err.message:'Ophalen mislukt.')};
  }
  this._schedule();
 };
})();
