/* Energie › Batterij: hoogste netbelasting per week ten opzichte van de 1×40 A-aansluiting.
 * Alleen lezen: Recorder-statistiek van de vermogenssensoren; geen servicecalls, geen opslagkeys.
 * De weekpiek is de hoogste 'max' van de P1-vermogensreeks. Een ontbrekend uur blijft ontbrekend (nooit 0).
 * Dekking: ontbrekende uren en 5-minutenvakken zijn zichtbaar, uitval binnen een vak alleen in de ruwe historie.
 * Die wordt alleen rond de weekpieken en voor het lopende uur gelezen; volledige dekking wordt daarom nooit beweerd.
 * Ampère is een schatting uit vermogen bij 230 V; het is geen gemeten stroom.
 */
const EHPK_WEEKS=8;
const EHPK_HOUR=3600000;
const EHPK_SLOT=300000; // zo vaak verversen: de Recorder maakt elke 5 minuten statistiek
const EHPK_SETTLE=60000; // tijd die de Recorder krijgt om een afgelopen vak te verwerken
const EHPK_VOLT=230;
const EHPK_LIMIT_A=40;
const EHPK_ON_W=200; // lager dan dit telt een apparaat niet als onderdeel van de combinatie
const EHPK_SYNC=60000; // wisselt een apparaat binnen deze marge rond de piek, dan is aan/uit onzeker

// Kalenderweken vanaf maandag (lokale tijd), nieuwste eerst. until = einde van het laatste volledige uur; het lopende uur telt apart mee.
function ehPkWeeks(now){
 const d=new Date(now),monday=d.getDate()-(d.getDay()+6)%7,done=Math.floor((now-EHPK_SETTLE)/EHPK_HOUR)*EHPK_HOUR;
 return Array.from({length:EHPK_WEEKS},(_,i)=>{
  const from=new Date(d.getFullYear(),d.getMonth(),monday-7*i).getTime();
  const to=new Date(d.getFullYear(),d.getMonth(),monday-7*i+7).getTime();
  const until=Math.max(from,Math.min(to,done));
  return {from,to,until,current:i===0,expected:Math.round((until-from)/EHPK_HOUR)};
 });
}
function ehPkSources(c){
 const list=[{key:'alfen',name:'Auto (Alfen)',id:c.laden},{key:'praktijk',name:'Praktijkruimte',id:c.praktijk}];
 for(const x of (Array.isArray(c.piek_apparaten)?c.piek_apparaten:[])){
  const id=typeof x==='string'?x:x?.entity;
  if(id)list.push({key:id,name:(typeof x==='object'&&x.naam)||id,id});
 }
 // Elke sensor telt één keer, anders gaat hij dubbel van het huisverbruik af. De eerste naam wint.
 return list.filter((s,i)=>s.id&&list.findIndex(o=>o.id===s.id)===i);
}
// Statistiekrijen in watt, per begintijd. Onbekende eenheid = geen reeks.
function ehPkRows(stats,h,id){
 const f=id?eh3Factor(h,id,'power'):null,map=new Map();
 if(f===null)return map;
 const num=v=>Number.isFinite(v)?v*f:null;
 for(const r of (Array.isArray(stats?.[id])?stats[id]:[])){
  const t=ehStatTime(r.start);
  if(Number.isFinite(t))map.set(t,{max:num(r.max),min:num(r.min),mean:num(r.mean)});
 }
 return map;
}
// Hoogste belasting in één interval: afname of teruglevering, de zekering merkt beide.
function ehPkLoad(row,sign){
 if(!row||row.max===null||row.min===null)return null;
 const imp=sign==='export_positive'?-row.min:row.max,exp=sign==='export_positive'?row.max:-row.min;
 return exp>imp?{w:Math.max(0,exp),dir:'teruglevering'}:{w:Math.max(0,imp),dir:'afname'};
}
// Milliseconden in [from,to) waarin de sensor volgens de ruwe historie geen waarde gaf.
function ehPkGap(samples,from,to){
 return samples.reduce((sum,s,i)=>s.v!==null?sum:sum+Math.max(0,Math.min(to,samples[i+1]?samples[i+1].t:to)-Math.max(from,s.t)),0);
}
// Hoogste belasting in het lopende uur, uit 5-minutenvakken en ruwe metingen; null = nog niets gemeten.
function ehPkOpenPeak(from,sign,fineRows,samples){
 const end=from+EHPK_HOUR,loads=[];
 for(const [t,row] of (fineRows||[]))if(t>=from&&t<end)loads.push(ehPkLoad(row,sign));
 (samples||[]).forEach((s,i)=>{
  if(s.v!==null&&s.t<end&&!(samples[i+1]&&samples[i+1].t<=from))loads.push(ehPkLoad({max:s.v,min:s.v},sign));
 });
 const best=loads.filter(Boolean).reduce((a,b)=>a&&a.w>=b.w?a:b,null);
 return best&&{t:from,w:best.w,dir:best.dir,open:true};
}
// fineRows = 5-minutenreeks van het netvermogen: 12 vakken per uur zonder zichtbaar gat.
function ehPkWeekPeaks(rows,weeks,sign,fineRows,openSamples){
 const blocks=new Map();let oldest=Infinity;
 for(const [t,row] of (fineRows||[])){
  if(!ehPkLoad(row,sign))continue;
  const hour=Math.floor(t/EHPK_HOUR)*EHPK_HOUR;
  blocks.set(hour,(blocks.get(hour)||0)+1);oldest=Math.min(oldest,hour);
 }
 return weeks.map(week=>{
  let peak=null,hours=0,partial=0,unknown=0;
  for(const [t,row] of rows){
   if(t<week.from||t>=week.until)continue;
   const load=ehPkLoad(row,sign);
   if(!load)continue;
   hours++;
   const n=blocks.get(t)||0;
   // Het oudste uur kan door het opschonen van de Recorder zijn afgekapt: niet vast te stellen.
   const cover=n>=12?'filled':n&&t!==oldest?'partial':'unknown';
   if(cover==='partial')partial++;else if(cover==='unknown')unknown++;
   if(!peak||load.w>peak.w)peak={t,w:load.w,dir:load.dir,cover};
  }
  const open=week.current?ehPkOpenPeak(week.until,sign,fineRows,openSamples):null;
  if(open&&(!peak||open.w>peak.w))peak=open;
  return Object.assign({},week,{peak,open:!!open,hours,partial,unknown,missing:Math.max(0,week.expected-hours)});
 });
}
// Ruwe historie in watt, op tijd. Niet-numeriek (unavailable) blijft null.
function ehPkSamples(history,h,id){
 const f=id?eh3Factor(h,id,'power'):null;
 if(f===null)return [];
 return (Array.isArray(history?.[id])?history[id]:[]).map(x=>{
  const s=x.s!==undefined?x.s:x.state,v=s===null||String(s).trim()===''?NaN:Number(s);
  return {t:x.lu!==undefined?x.lu*1000:Date.parse(x.last_updated||x.last_changed||''),v:Number.isFinite(v)?v*f:null};
 }).filter(p=>Number.isFinite(p.t)).sort((a,b)=>a.t-b.t);
}
// Eerste moment in het piekuur waarop de netmeter precies de piek aangaf.
function ehPkInstant(samples,peak,sign){
 const flip=(sign==='export_positive')===(peak.dir==='afname')?-1:1;
 for(let i=0;i<samples.length;i++){
  const s=samples[i],next=samples[i+1];
  if(s.v===null||Math.abs(s.v*flip-peak.w)>=0.5)continue;
  if(s.t>=peak.t+EHPK_HOUR||(next&&next.t<=peak.t))continue;
  return Math.max(s.t,peak.t);
 }
 return null;
}
// Waarde op het piekmoment. Wisselt aan/uit rond dat moment, dan lopen de meters mogelijk niet gelijk.
function ehPkAt(samples,at){
 let before=null;const near=[];
 for(const s of samples){
  // Beide grenzen horen bij de marge: precies 60 seconden ervoor of erna is ook onzeker.
  if(s.t<at-EHPK_SYNC)before=s;else if(s.t<=at+EHPK_SYNC)near.push(s);
 }
 const around=before?[before].concat(near):near,now=around.filter(s=>s.t<=at).pop();
 if(!now||around.some(s=>s.v===null))return {w:null};
 const on=now.v>=EHPK_ON_W;
 return around.some(s=>(s.v>=EHPK_ON_W)!==on)?{w:null,changing:true}:{w:now.v};
}
// Wat liep er tegelijk? Bij voorkeur de ruwe metingen op het piekmoment (minutes 0).
// Anders alleen gemiddelden (5 minuten of het uur): dan is de combinatie op het piekmoment onbekend.
function ehPkCombination(peak,hourStats,fineStats,history,h,c,sign){
 let at=ehPkInstant(ehPkSamples(history,h,c.net),peak,sign),minutes=0,read;
 if(at!==null)read=id=>ehPkAt(ehPkSamples(history,h,id),at);
 else{
  let stats=hourStats;at=peak.t;minutes=60;
  // Alleen een interval met hetzelfde vermogen en dezelfde richting bevat de piek (marge: afronding).
  for(const [t,row] of ehPkRows(fineStats,h,c.net)){
   const load=ehPkLoad(row,sign);
   if(t>=peak.t&&t<peak.t+EHPK_HOUR&&load&&load.dir===peak.dir&&Math.abs(load.w-peak.w)<0.5){at=t;minutes=5;stats=fineStats;break;}
  }
  read=id=>{const r=ehPkRows(stats,h,id).get(at);return {w:r?r.mean:null};};
 }
 const parts=ehPkSources(c).map(s=>Object.assign({key:s.key,name:s.name},read(s.id)));
 const net=minutes?read(c.net).w:(peak.dir==='afname'?1:-1)*(sign==='export_positive'?-1:1)*peak.w;
 // Zonder gekoppelde sensor is de opwek onbekend, tenzij vaststaat dat er geen panelen zijn.
 const none=c.geen_zonnepanelen===true,sun=none?{w:0}:c.zonnepanelen?read(c.zonnepanelen):{w:null},pv=sun.w;
 let rest=null,restMinimum=false;
 if(net!==null&&parts.every(p=>p.w!==null)){
  // Zonder zonmeting is de rest een ondergrens: opwek is nooit negatief.
  const raw=(sign==='export_positive'?-net:net)+(pv===null?0:Math.max(0,pv))-parts.reduce((a,p)=>a+Math.max(0,p.w),0);
  if(raw>=-EH_BAL_NOISE_W){rest=Math.max(0,raw);restMinimum=pv===null;}
 }
 return {at,minutes,parts,pv:none?undefined:pv,pvChanging:!!sun.changing,pvUnlinked:!none&&!c.zonnepanelen,rest,restMinimum};
}
// Uitval in het piekuur die in de vakken niet te zien was, telt alsnog als gedeeltelijk gemeten.
function ehPkMarkGap(w,samples){
 if(w.peak.open||w.peak.cover==='partial'||!ehPkGap(samples,w.peak.t,w.peak.t+EHPK_HOUR))return;
 if(w.peak.cover==='unknown')w.unknown--;
 w.partial++;w.peak.cover='partial';
}
// previous = weken uit de vorige verversing met dezelfde instellingen: hun ruwe historie hoeft niet opnieuw.
async function ehPkFetch(h,c,now,previous){
 const weeks=ehPkWeeks(now),sign=eh3Sign(c);
 const ids=[...new Set([c.net,c.zonnepanelen].concat(ehPkSources(c).map(s=>s.id)).filter(Boolean))];
 const read=(from,to,period)=>h.callWS({type:'recorder/statistics_during_period',start_time:new Date(from).toISOString(),end_time:new Date(to).toISOString(),statistic_ids:ids,period,types:['max','min','mean']});
 const raw=(from,to)=>h.callWS({type:'history/history_during_period',start_time:new Date(from).toISOString(),end_time:new Date(to).toISOString(),entity_ids:ids,include_start_time_state:true,significant_changes_only:false,minimal_response:true,no_attributes:true});
 const from=weeks[weeks.length-1].from,to=weeks[0].until;
 const hourStats=await read(from,to,'hour');
 // De Recorder bewaart 5-minutenstatistiek en ruwe historie maar beperkt; zonder geldt het uur.
 let fine={},openRaw={};
 await Promise.all([
  read(from,now,'5minute').then(x=>{fine=x;},()=>{ /* dekking dan niet vast te stellen */ }),
  raw(to-5*60000,now).then(x=>{openRaw=x;},()=>{ /* dan alleen de 5-minutenvakken */ })
 ]);
 const out=ehPkWeekPeaks(ehPkRows(hourStats,h,c.net),weeks,sign,ehPkRows(fine,h,c.net),ehPkSamples(openRaw,h,c.net));
 await Promise.all(out.map(async w=>{
  if(!w.peak)return;
  const old=(previous||[]).find(p=>p.rawRead&&p.from===w.from&&!p.peak.open&&!w.peak.open&&p.peak.t===w.peak.t&&p.peak.w===w.peak.w&&p.peak.dir===w.peak.dir);
  if(old){
   w.rawRead=true;w.combination=old.combination;w.gap=old.gap;
   if(w.gap)ehPkMarkGap(w,[{t:w.peak.t,v:null}]);
   return;
  }
  let history={};
  if(w.peak.open)history=openRaw;
  else try{history=await raw(w.peak.t-5*60000,w.peak.t+EHPK_HOUR+EHPK_SYNC);w.rawRead=true;}catch(_){ /* dan alleen gemiddelden */ }
  const samples=ehPkSamples(history,h,c.net);
  w.gap=ehPkGap(samples,w.peak.t,w.peak.t+EHPK_HOUR)>0;
  ehPkMarkGap(w,samples);
  w.combination=ehPkCombination(w.peak,hourStats,fine,history,h,c,sign);
 }));
 return out;
}

const ehPkKw=w=>ehFmt(w/1000,1)+' kW';
const ehPkAmp=w=>Math.round(w/EHPK_VOLT);
const ehPkDay=(t,o)=>new Date(t).toLocaleDateString('nl-NL',o||{day:'numeric',month:'short'});
const ehPkClock=t=>new Date(t).toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'});
function ehPkCombinationText(k){
 // Bij gemiddelden geen drempel van 200 W en geen '+': kort gebruik mag niet wegvallen of gelijktijdig lijken.
 const min=k.minutes?EH_BAL_NOISE_W:EHPK_ON_W;
 const on=k.parts.filter(p=>p.w!==null&&p.w>=min).map(p=>({w:p.w,text:p.name+' '+ehPkKw(p.w)}));
 if(k.rest!==null&&k.rest>=min)on.push({w:k.rest,text:'overig huis '+(k.restMinimum?'minstens ':'')+ehPkKw(k.rest)});
 const bits=[on.sort((a,b)=>b.w-a.w).map(x=>x.text).join(k.minutes?' · ':' + ')||(k.minutes?'geen verbruik bekend':'geen apparaat boven '+EHPK_ON_W+' W bekend')];
 const gone=k.parts.filter(p=>p.w===null).map(p=>p.name+(p.changing?': wisselde rond de piek, onzeker':': ontbreekt'));
 if(k.pv===null)gone.push('Zonnepanelen: '+(k.pvUnlinked?'geen sensor gekoppeld':k.pvChanging?'wisselde rond de piek, onzeker':'ontbreekt'));
 else if(k.pv>=min)bits.push('zon wekte '+ehPkKw(k.pv)+' op');
 if(k.rest===null)gone.push('overig huis: niet te berekenen');
 const when=!k.minutes?'Op het piekmoment ('+ehPkClock(k.at)+')':
  'Combinatie op het piekmoment onbekend. Gemiddeld '+(k.minutes===5?'in de 5 minuten':'over het hele uur')+' vanaf '+ehPkClock(k.at)+' (niet per se tegelijk)';
 return when+': '+bits.concat(gone).join(' · ');
}
function ehPkWeekHtml(w){
 const label=(w.current?'Deze week':'Week van '+ehPkDay(w.from));
 const short=[w.missing?w.missing+' van '+w.expected+' uur zonder meting':'',w.partial?w.partial+' uur maar gedeeltelijk gemeten':''].filter(Boolean).join(', ');
 const gap=[short?short+'; de echte piek kan hoger zijn.':'',w.unknown?'Van '+w.unknown+' uur is niet vast te stellen of het volledig is gemeten.':'',w.current?(w.open?'Het lopende uur telt mee, maar is nog niet compleet.':'Het lopende uur heeft nog geen metingen.'):''].filter(Boolean).join(' ');
 if(!w.peak)return '<li><strong>'+label+'</strong> <span>'+(w.expected?'Ontbreekt: geen metingen.':'Nog geen metingen.')+'</span></li>';
 const amp=ehPkAmp(w.peak.w),pct=w.peak.w/(EHPK_VOLT*EHPK_LIMIT_A)*100;
 return '<li><strong>'+label+'</strong> <span>≈ '+amp+' A · '+ehPkKw(w.peak.w)+(w.peak.dir==='teruglevering'?' teruglevering':'')+' · '+ehFmt(pct,0)+'% van 40 A</span>'+
  '<div class="ehpk-bar" aria-hidden="true"><i class="'+(pct>=100?'over':pct>=80?'high':'')+'" style="width:'+Math.min(100,pct).toFixed(1)+'%"></i></div>'+
  '<small>'+ehEsc(ehPkDay(w.peak.t,{weekday:'short',day:'numeric',month:'short'}))+'. '+(w.combination?ehEsc(ehPkCombinationText(w.combination)):'')+'</small>'+
  (gap?'<small class="ehpk-gap">'+gap+'</small>':'')+'</li>';
}
function ehPkHtml(card){
 const r=card._ehPk;
 let body;
 if(!r||(!r.weeks&&!r.error))body='<p class="subtle">Weekpieken worden opgehaald…</p>';
 else if(r.error)body='<p class="subtle">'+ehEsc(r.error)+'</p>';
 else if(!r.weeks.some(w=>w.peak))body='<p class="subtle">Ontbreekt: de sensor voor netvermogen heeft geen meetreeks. Controleer de koppeling, de eenheid (W of kW) en state_class.</p>';
 else{
  const top=r.weeks.filter(w=>w.peak).reduce((a,b)=>b.peak.w>a.peak.w?b:a);
  const room=EHPK_LIMIT_A*EHPK_VOLT-top.peak.w,gaps=r.weeks.some(w=>w.missing||w.partial);
  body='<p><strong>Hoogste in '+EHPK_WEEKS+' weken: ≈ '+ehPkAmp(top.peak.w)+' A.</strong> '+
   (room>=0.5?'Daarboven bleef hoogstens ≈ '+ehPkAmp(room)+' A ('+ehPkKw(room)+') over.':
    room>-0.5?'Daarmee is de aansluiting van 40 A bereikt: controleer de belasting of de sensor.':
    'Dat is meer dan de aansluiting van 40 A: controleer de belasting of de sensor.')+(gaps?' Er ontbreken metingen.':'')+' Of alles is gemeten, staat niet vast.'+'</p>'+
   '<ul class="ehpk-list">'+r.weeks.map(ehPkWeekHtml).join('')+'</ul>';
 }
 return '<section class="subsection ehpk"><div class="section-title">'+ehIcon('bolt')+' Hoe dicht zit je tegen de 40 A?</div>'+body+
  '<p class="subtle">Ampère is geschat uit het P1-vermogen bij 230 V, niet als stroom gemeten. Pieken korter dan het meetinterval van de sensor zijn niet zichtbaar, en korte uitval van de sensor (tot bijna 10 minuten) is buiten de piekuren niet te zien. Sensoren melden niet exact tegelijk. Alleen apart gemeten apparaten krijgen een naam; de rest (bijvoorbeeld oven of kookplaat zonder eigen meter) is overig huis. Dit is geen elektrotechnische keuring.</p></section>';
}
function ehPkCss(){
 return ['/* EHPK PIEK */',
  '.ehpk-list{list-style:none;margin:8px 0;padding:0;display:grid;gap:12px}',
  '.ehpk-list small{display:block;color:#a9c5d6;font-size:12px;overflow-wrap:anywhere}',
  '.ehpk-list small.ehpk-gap{color:#ffd27a}',
  '.ehpk-bar{height:7px;border-radius:9px;background:#0b2132;margin:5px 0;overflow:hidden}',
  '.ehpk-bar i{display:block;height:100%;background:#38e8a1}.ehpk-bar i.high{background:#ffb84d}.ehpk-bar i.over{background:#ff6b6b}'
 ].join('\n');
}
(function ehPkInstall(){
 const P=EnergiehuisCard.prototype,previous=P._render;
 P._ehPkLoad=async function(){
  const h=this._hass,c=this.config;
  if(!h?.callWS||!c)return;
  const now=Date.now();
  const cfg=[c.net,c.zonnepanelen,c.geen_zonnepanelen===true,eh3Sign(c)].concat(ehPkSources(c).map(s=>s.id+'='+s.name)).join('|');
  const key=Math.floor((now-EHPK_SETTLE)/EHPK_SLOT)+'|'+cfg;
  if(this._ehPk?.key===key)return;
  const previous=this._ehPk?.cfg===cfg?this._ehPk.weeks:null;
  // Oude uitkomst blijft staan tijdens verversen; een fout wordt na 5 minuten opnieuw geprobeerd.
  this._ehPk=Object.assign({},this._ehPk,{key});
  let next;
  try{next={key,cfg,weeks:await ehPkFetch(h,c,now,previous)};}
  catch(_){next={key,cfg,error:'Meetreeks niet beschikbaar. Controleer de Recorder-integratie.'};}
  if(this._ehPk.key===key){this._ehPk=next;this._schedule();}
 };
 P._render=function(){
  previous.call(this);
  if(!this.config||!this._hass||this._view!=='battery')return;
  const root=this.shadowRoot,main=root?.querySelector?.('.shell main');
  if(!main||main.querySelector('.ehpk'))return;
  const style=root.querySelector('style');
  if(style&&!style.textContent.includes('/* EHPK PIEK */'))style.textContent+='\n'+ehPkCss();
  this._ehPkLoad();
  main.insertAdjacentHTML('beforeend',ehPkHtml(this));
 };
})();
