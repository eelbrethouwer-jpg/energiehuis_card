/* Energie › Batterij: hoogste netbelasting per week ten opzichte van de 1×40 A-aansluiting.
 * Alleen lezen: Recorder-statistiek van de vermogenssensoren; geen servicecalls, geen opslagkeys.
 * De weekpiek is de hoogste 'max' van de P1-vermogensreeks. Een ontbrekend uur blijft ontbrekend (nooit 0).
 * Ampère is een schatting uit vermogen bij 230 V; het is geen gemeten stroom.
 */
const EHPK_WEEKS=8;
const EHPK_HOUR=3600000;
const EHPK_VOLT=230;
const EHPK_LIMIT_A=40;
const EHPK_ON_W=200; // lager dan dit telt een apparaat niet als onderdeel van de combinatie

// Kalenderweken vanaf maandag (lokale tijd), nieuwste eerst. Alleen volledige, verstreken uren tellen mee.
function ehPkWeeks(now){
 const d=new Date(now),monday=d.getDate()-(d.getDay()+6)%7,done=Math.floor(now/EHPK_HOUR)*EHPK_HOUR;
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
function ehPkWeekPeaks(rows,weeks,sign){
 return weeks.map(week=>{
  let peak=null,hours=0;
  for(const [t,row] of rows){
   if(t<week.from||t>=week.until)continue;
   const load=ehPkLoad(row,sign);
   if(!load)continue;
   hours++;
   if(!peak||load.w>peak.w)peak={t,w:load.w,dir:load.dir};
  }
  return Object.assign({},week,{peak,hours,missing:Math.max(0,week.expected-hours)});
 });
}
// Wat liep er tegelijk? Gemiddelden over hetzelfde interval, zodat de optelling klopt.
// Bij voorkeur de 5 minuten met de piek; anders (niet meer bewaard of onvolledig) het hele uur.
function ehPkCombination(peak,hourStats,fineStats,h,c,sign){
 let at=peak.t,minutes=60,stats=hourStats;
 // Alleen een interval met hetzelfde vermogen en dezelfde richting is het piekmoment (marge: afronding).
 for(const [t,row] of ehPkRows(fineStats,h,c.net)){
  const load=ehPkLoad(row,sign);
  if(t>=peak.t&&t<peak.t+EHPK_HOUR&&load&&load.dir===peak.dir&&Math.abs(load.w-peak.w)<0.5){at=t;minutes=5;stats=fineStats;break;}
 }
 const mean=id=>{const r=ehPkRows(stats,h,id).get(at);return r?r.mean:null;};
 const parts=ehPkSources(c).map(s=>({key:s.key,name:s.name,w:mean(s.id)}));
 const net=mean(c.net),pv=c.zonnepanelen?mean(c.zonnepanelen):0;
 let rest=null,restMinimum=false;
 if(net!==null&&parts.every(p=>p.w!==null)){
  // Zonder zonmeting is de rest een ondergrens: opwek is nooit negatief.
  const raw=(sign==='export_positive'?-net:net)+(pv===null?0:Math.max(0,pv))-parts.reduce((a,p)=>a+Math.max(0,p.w),0);
  if(raw>=-EH_BAL_NOISE_W){rest=Math.max(0,raw);restMinimum=pv===null;}
 }
 return {at,minutes,parts,pv:c.zonnepanelen?pv:undefined,rest,restMinimum};
}
async function ehPkFetch(h,c,now){
 const weeks=ehPkWeeks(now),sign=eh3Sign(c);
 const ids=[...new Set([c.net,c.zonnepanelen].concat(ehPkSources(c).map(s=>s.id)).filter(Boolean))];
 const read=(from,to,period)=>h.callWS({type:'recorder/statistics_during_period',start_time:new Date(from).toISOString(),end_time:new Date(to).toISOString(),statistic_ids:ids,period,types:['max','min','mean']});
 const from=weeks[weeks.length-1].from,to=weeks[0].until;
 const hourStats=to>from?await read(from,to,'hour'):{};
 const out=ehPkWeekPeaks(ehPkRows(hourStats,h,c.net),weeks,sign);
 await Promise.all(out.map(async w=>{
  if(!w.peak)return;
  let fine={};
  try{fine=await read(w.peak.t,w.peak.t+EHPK_HOUR,'5minute');}catch(_){ /* dan geldt het uur */ }
  w.combination=ehPkCombination(w.peak,hourStats,fine,h,c,sign);
 }));
 return out;
}

const ehPkKw=w=>ehFmt(w/1000,1)+' kW';
const ehPkAmp=w=>Math.round(w/EHPK_VOLT);
const ehPkDay=(t,o)=>new Date(t).toLocaleDateString('nl-NL',o||{day:'numeric',month:'short'});
const ehPkClock=t=>new Date(t).toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit'});
function ehPkCombinationText(k){
 const on=k.parts.filter(p=>p.w!==null&&p.w>=EHPK_ON_W).map(p=>({name:p.name,w:p.w,text:p.name+' '+ehPkKw(p.w)}));
 if(k.rest!==null&&k.rest>=EHPK_ON_W)on.push({w:k.rest,text:'overig huis '+(k.restMinimum?'minstens ':'')+ehPkKw(k.rest)});
 const bits=[on.sort((a,b)=>b.w-a.w).map(x=>x.text).join(' + ')||'geen apparaat boven '+EHPK_ON_W+' W bekend'];
 const gone=k.parts.filter(p=>p.w===null).map(p=>p.name+': ontbreekt');
 if(k.pv===null)gone.push('Zonnepanelen: ontbreekt');
 else if(k.pv>=EHPK_ON_W)bits.push('zon wekte '+ehPkKw(k.pv)+' op');
 if(k.rest===null)gone.push('overig huis: niet te berekenen');
 const when=k.minutes===5?'Gemiddeld in de 5 minuten vanaf '+ehPkClock(k.at):'Combinatie op het piekmoment ontbreekt. Gemiddeld over het hele uur vanaf '+ehPkClock(k.at)+' (tijdens de piek kan het hoger zijn geweest)';
 return when+': '+bits.concat(gone).join(' · ');
}
function ehPkWeekHtml(w){
 const label=(w.current?'Deze week':'Week van '+ehPkDay(w.from));
 const gap=w.missing?w.missing+' van '+w.expected+' uur zonder meting; de echte piek kan hoger zijn.':'';
 if(!w.peak)return '<li><strong>'+label+'</strong> <span>'+(w.expected?'Ontbreekt: geen metingen.':'Nog geen volledig uur gemeten.')+'</span></li>';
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
  const room=EHPK_LIMIT_A*EHPK_VOLT-top.peak.w,gaps=r.weeks.some(w=>w.missing);
  body='<p><strong>Hoogste in '+EHPK_WEEKS+' weken: ≈ '+ehPkAmp(top.peak.w)+' A.</strong> '+
   (room>=0.5?(gaps?'Daarboven bleef hoogstens ':'Daarboven bleef ')+'≈ '+ehPkAmp(room)+' A ('+ehPkKw(room)+') over.':
    room>-0.5?'Daarmee is de aansluiting van 40 A bereikt: controleer de belasting of de sensor.':
    'Dat is meer dan de aansluiting van 40 A: controleer de belasting of de sensor.')+(gaps?' Er ontbreken metingen.':'')+'</p>'+
   '<ul class="ehpk-list">'+r.weeks.map(ehPkWeekHtml).join('')+'</ul>';
 }
 return '<section class="subsection ehpk"><div class="section-title">'+ehIcon('bolt')+' Hoe dicht zit je tegen de 40 A?</div>'+body+
  '<p class="subtle">Ampère is geschat uit het P1-vermogen bij 230 V, niet als stroom gemeten. Pieken korter dan het meetinterval van de sensor zijn niet zichtbaar. Alleen apart gemeten apparaten krijgen een naam; de rest (bijvoorbeeld oven of kookplaat zonder eigen meter) is overig huis. Dit is geen elektrotechnische keuring.</p></section>';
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
  const key=[Math.floor(now/EHPK_HOUR),c.net,c.zonnepanelen,eh3Sign(c)].concat(ehPkSources(c).map(s=>s.id+'='+s.name)).join('|');
  if(this._ehPk?.key===key)return;
  // Oude uitkomst blijft staan tijdens verversen; een fout wordt pas het volgende uur opnieuw geprobeerd.
  this._ehPk=Object.assign({},this._ehPk,{key});
  let next;
  try{next={key,weeks:await ehPkFetch(h,c,now)};}
  catch(_){next={key,error:'Meetreeks niet beschikbaar. Controleer de Recorder-integratie.'};}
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
