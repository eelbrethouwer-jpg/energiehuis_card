'use strict';
// Eén korte lijst met geldige adviezen uit de bestaande bronnen (praktijk en weer, vorig jaar, patronen). Zuivere functies.
// Alleen vooraf gekozen velden; geen token, geen uurreeksen, geen bediening. Budget- en laadmeldingen staan elders en komen hier niet in.
const {practiceAdvice}=require('../predictive/practice-weather.cjs');
const MAX=8,HOUR=3600e3,TONE={watch:0,good:1,info:2};
const YEAR_NAMES={gasM3:'Gas',gridImportKwh:'Stroom van het net',gridExportKwh:'Teruglevering',practiceImportKwh:'Praktijkruimte'},PERIODS=['week','month','year'];
const cut=(v,n)=>v===null||v===undefined?null:String(v).slice(0,n);
const n0=v=>String(Math.round(Math.abs(v))),n1=v=>Math.abs(v).toFixed(1).replace('.',',');
// Per kanaal hooguit één periode; yearAdvice() heeft al bepaald of het verschil groot genoeg is.
function yearItems(cmp){
  const out=[],at=Date.parse(cmp?.at||'');if(!Number.isFinite(at))return out;
  for(const [channel,name] of Object.entries(YEAR_NAMES)){
    const period=PERIODS.find(k=>(cmp.advice||[]).some(a=>a.channel===channel&&a.period===k)),ch=cmp.comparison?.channels?.[channel],p=ch?.periods?.find(x=>x.period===period);
    if(!period||!p||!Number.isFinite(p.diffPct))continue;
    const less=p.diffValue<0,adj=p.weather?.status==='ok'?p.weather.adjustedDiffPct:null;
    const weather=channel!=='gasM3'?'':adj!==null?` Gecorrigeerd voor de kou: ${n0(adj)}% ${adj<0?'minder':'meer'}.`:' Niet gecorrigeerd voor de kou.';
    const judged=channel==='gasM3'&&adj!==null?adj<0:less;
    out.push({id:`year-${channel}-${period}`,channel,tone:channel==='gridExportKwh'?'info':judged?'good':'watch',title:`${name} ${p.label}: ${n0(p.diffPct)}% ${less?'minder':'meer'} dan vorig jaar`,text:`${n1(p.diffValue)} ${ch.unit} ${less?'minder':'meer'} over dezelfde uren.${weather}`,action:null,
      basis:`${p.comparedHours} van ${p.elapsedHours} uur vergeleken`,validUntil:new Date(at+3*HOUR).toISOString()});
  }
  return out;
}
const patternItems=decisions=>(decisions||[]).filter(d=>['anomaly','practice','solar'].includes(d.kind)&&!d.supersededBy).map(d=>({id:d.id,channel:d.kind==='practice'||/^anomaly-practice/.test(d.id)?'practice':d.kind,tone:d.kind==='solar'?'info':'watch',title:d.title,text:d.reason,action:d.action,basis:null,validUntil:d.expiresAt}));
function adviceList({practice=null,practiceAt=null,yearComparison=null,decisions=[],now}){
  const weather=practiceAt?practiceAdvice(practice,practiceAt):[];
  // Over het totale praktijkverbruik hooguit één oordeel: met buitentemperatuur gaat voor. Ongewoon verbruik van dit moment blijft wel staan.
  const rest=[...yearItems(yearComparison),...patternItems(decisions)].filter(a=>!(weather.length&&(/^(year-practiceImportKwh|practice-up)-/.test(a.id)))),seen=new Set();
  return [...weather,...rest].filter(a=>Date.parse(a.validUntil)>now&&!seen.has(a.id)&&seen.add(a.id)).sort((a,b)=>TONE[a.tone]-TONE[b.tone]).slice(0,MAX)
    .map(a=>({id:cut(a.id,80),channel:cut(a.channel,30),tone:a.tone,title:cut(a.title,120),text:cut(a.text,240),action:cut(a.action,160),basis:cut(a.basis,120),validUntil:a.validUntil}));
}
// Eén regel over de stand van het praktijkmodel, ook als er geen advies is.
function practiceStatus(practice){
  if(!practice)return {status:'pending',text:'Wordt kort na de start berekend.'};
  if(practice.status!=='ok')return {status:'unavailable',text:`Niet te beoordelen: ${practice.reason}.`};
  const r=[practice.week,practice.day].find(x=>['lower','higher'].includes(x.status))||[practice.week,practice.day].find(x=>x.status==='normal')||[practice.day,practice.week].find(x=>x.status!=='learning')||practice.day;
  if(r.status==='learning')return {status:'learning',text:r.daysUsed<r.daysNeeded?`Nog aan het leren: ${r.daysUsed} van ${r.daysNeeded} dagen.`:`Nog aan het leren: ${r.reason}.`};
  if(r.status==='normal')return {status:'normal',text:'Normaal verbruik voor deze buitentemperatuur.'};
  if(r.status==='lower'||r.status==='higher')return {status:r.status,text:r.status==='lower'?'Lager dan normaal bij deze buitentemperatuur.':'Hoger dan normaal bij deze buitentemperatuur.'};
  return {status:r.status,text:`Niet te beoordelen: ${r.reason}.`};
}
module.exports={MAX,adviceList,practiceStatus};
