'use strict';
// Eén korte lijst met geldige adviezen uit de bestaande bronnen (verbruik en weer, vorig jaar, patronen, vloerverwarming, cv-ketel). Zuivere functies.
// Alleen vooraf gekozen velden; geen token, geen uurreeksen, geen bediening. Budget- en laadmeldingen staan elders en komen hier niet in.
const {CHANNELS,weatherAdvice}=require('../predictive/usage-weather.cjs');
const {outdoorText,NOT_CORRECTED,gasVerdict}=require('./year-comparison.cjs');
const {anomalyText}=require('../intelligence.cjs');
const MAX=8,HOUR=3600e3,TONE={watch:0,good:1,info:2};
const YEAR_NAMES={gasM3:'Gas',gridImportKwh:'Stroom van het net',gridExportKwh:'Teruglevering',practiceImportKwh:'Praktijkruimte'},PERIODS=['week','month','year'];
const cut=(v,n)=>v===null||v===undefined?null:String(v).slice(0,n);
const n0=v=>String(Math.round(Math.abs(v))),n1=v=>Math.abs(v).toFixed(1).replace('.',',');
// Alleen gas krijgt een oordeel, en alleen na correctie voor de buitentemperatuur; de rest is een neutrale mededeling, want minder verbruik kan ook zachter weer of minder autoladen zijn.
// Per kanaal hooguit één periode; yearAdvice() heeft al bepaald of het verschil groot genoeg is.
function yearItems(cmp){
  const out=[],at=Date.parse(cmp?.at||'');if(!Number.isFinite(at))return out;
  for(const [channel,name] of Object.entries(YEAR_NAMES)){
    const period=PERIODS.find(k=>(cmp.advice||[]).some(a=>a.channel===channel&&a.period===k)),ch=cmp.comparison?.channels?.[channel],p=ch?.periods?.find(x=>x.period===period);
    if(!period||!p||!Number.isFinite(p.diffPct))continue;
    const less=p.diffValue<0,adj=p.weather?.status==='ok'?p.weather.adjustedDiffPct:null;
    const verdict=channel==='gasM3'?gasVerdict(p):null,tone=verdict==='lower'?'good':verdict==='higher'?'watch':'info',not=NOT_CORRECTED[channel];
    const title=adj!==null?`${name} ${p.label}: ${n0(adj)==='0'?'evenveel als':`${n0(adj)}% ${adj<0?'minder':'meer'} dan`} vorig jaar bij gelijk weer`:`${name} ${p.label}: ${n0(p.diffPct)}% ${less?'minder':'meer'} dan vorig jaar`;
    const text=adj!==null?`Schatting na correctie voor de buitentemperatuur. Gemeten: ${n0(p.diffPct)}% ${less?'minder':'meer'} (${n1(p.diffValue)} ${ch.unit}).`:`${n1(p.diffValue)} ${ch.unit} ${less?'minder':'meer'} over dezelfde uren.${not?` ${not[0].toUpperCase()+not.slice(1)}.`:''}`;
    out.push({id:`year-${channel}-${period}`,channel,tone,title,text:text+outdoorText(p),action:null,
      basis:`${p.comparedHours} van ${p.elapsedHours} uur vergeleken`,validUntil:new Date(at+3*HOUR).toISOString()});
  }
  return out;
}
const patternItems=decisions=>(decisions||[]).filter(d=>['practice','solar','standby'].includes(d.kind)&&!d.supersededBy).map(d=>({id:d.id,channel:d.kind,tone:d.kind==='solar'?'info':'watch',title:d.title,text:d.reason,action:d.action,basis:null,validUntil:d.expiresAt}));
// Ongewoon verbruik gaat over dit moment: alleen de laatste meting telt, niet de melding van eerder vandaag.
const nowItems=latest=>{
  const at=Date.parse(latest?.at||'');if(!Number.isFinite(at))return [];
  const s=latest.patterns?.standby,silent=s?.houseSensorSilent===true?[{id:'house-sensor-night',channel:'standby',tone:'watch',title:'Huissensor meet \'s nachts niet',text:`In ${s.houseMissingNights} van de laatste 7 nachten gaf de huissensor te weinig metingen. Waar dat kan, is het nachtverbruik berekend uit net min laadpaal.`,action:'Controleer de sensor bij house in entities_json.',basis:null,validUntil:new Date(at+HOUR).toISOString()}]:[];
  return silent.concat((latest.patterns?.anomalies||[]).map(a=>{const t=anomalyText(a);return {id:`anomaly-${a.channel}`,channel:a.channel==='practice'?'practice':'anomaly',tone:'watch',title:t.title,text:t.reason,action:t.action,basis:null,validUntil:new Date(at+HOUR).toISOString()};}));
};
// Per kanaal hooguit één oordeel over het totale verbruik: de vergelijking met de buitentemperatuur gaat voor.
const REPLACES={practice:/^(year-practiceImportKwh|practice-up)-/,gas:/^year-gasM3-/,heating:/^year-gasM3-/};
const judged=r=>r?.status==='ok'&&[r.day,r.week].some(x=>['lower','higher','normal'].includes(x?.status));
function adviceList({weather={},weatherAt=null,yearComparison=null,decisions=[],latest=null,floor=[],boiler=[],now}){
  // Zodra het verwarmingsgas zelf te beoordelen is, vervalt het oordeel over al het gas: warm water verstoort dat.
  if(judged(weather.heating))weather={...weather,gas:undefined};
  const own=weatherAt?Object.values(weather).flatMap(r=>weatherAdvice(r,weatherAt)):[];         // ongewoon verbruik van dit moment blijft er gewoon naast staan
  const rest=[...nowItems(latest),...yearItems(yearComparison),...patternItems(decisions),...floor,...boiler].filter(a=>!own.some(o=>REPLACES[o.channel]?.test(a.id))),seen=new Set();
  return [...own,...rest].filter(a=>Date.parse(a.validUntil)>now&&!seen.has(a.id)&&seen.add(a.id)).sort((a,b)=>TONE[a.tone]-TONE[b.tone]).slice(0,MAX)
    .map(a=>({id:cut(a.id,80),channel:cut(a.channel,30),tone:a.tone,title:cut(a.title,120),text:cut(a.text,240),action:cut(a.action,160),basis:cut(a.basis,120),validUntil:a.validUntil}));
}
// Eén regel over de stand van een kanaal, ook als er geen advies is.
function weatherStatus(result){
  if(!result)return {status:'pending',text:'Wordt kort na de start berekend.'};
  if(result.status!=='ok')return {status:'unavailable',text:`Niet te beoordelen: ${result.reason}.`};
  const r=[result.week,result.day].find(x=>['lower','higher'].includes(x.status))||[result.week,result.day].find(x=>x.status==='normal')||[result.day,result.week].find(x=>x.status!=='learning')||result.day;
  if(r.status==='learning')return {status:'learning',text:r.daysUsed<r.daysNeeded?`Nog aan het leren: ${r.daysUsed} van ${r.daysNeeded} dagen.`:`Nog aan het leren: ${r.reason}.`};
  if(r.status==='normal')return {status:'normal',text:'Normaal verbruik voor deze buitentemperatuur.'};
  if(r.status==='lower'||r.status==='higher')return {status:r.status,text:r.status==='lower'?'Lager dan normaal bij deze buitentemperatuur.':'Hoger dan normaal bij deze buitentemperatuur.'};
  return {status:r.status,text:`Niet te beoordelen: ${r.reason}.`};
}
// Alle kanalen voor de Beta-pagina.
const weatherOverview=weather=>Object.entries(CHANNELS).map(([channel,c])=>({channel,name:c.name,...weatherStatus(weather[channel])}));
module.exports={MAX,adviceList,weatherStatus,weatherOverview};
