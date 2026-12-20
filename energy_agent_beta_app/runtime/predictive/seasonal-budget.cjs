'use strict';
// Seizoensgebonden jaarbudget. Het maanddoel (bv. € 200) is een GEMIDDELD jaarbudget (€ 2.400 = 12 x), geen harde maandgrens.
// Zuivere functies; geen HA, geen opslag, geen servicecalls.
// Principes:
//  * Seizoensverdeling alleen uit ECHTE gegevens: eigen volledige maanden (alle 12 kalendermaanden aanwezig) of een door de eigenaar opgegeven profiel. Anders gelijkmatig, en zo gelabeld. Er worden geen profielen bedacht.
//  * Geen dubbeltelling: werkelijke kosten = elektriciteit (netto, dus inclusief EV-laden en zonnepanelen) + gas + vaste kosten, waarbij vaste kosten alleen worden opgeteld als ze niet al in de sensoren zitten.
//    EV-laden en zonnepanelen zijn verklaringen binnen de elektriciteitskosten en worden hier nooit opgeteld.
//  * Werkelijke kosten en betaalde voorschotten zijn afzonderlijke grootheden; hun verschil is een verrekeningsstand, geen afwijking van het budget.
const {dateKey}=require('../energy/time.cjs');
const num=v=>typeof v==='number'?(Number.isFinite(v)?v:null):(typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v.replace(',','.')))?Number(v.replace(',','.')):null);
const KEY=/^\d{4}-(0[1-9]|1[0-2])$/;
const r2=x=>x===null?null:Math.round(x*100)/100;
function budgetYearKeys(now,startMonth=1){
  const p=dateKey(now).split('-').map(Number);let y=p[0];const sm=Number.isInteger(startMonth)&&startMonth>=1&&startMonth<=12?startMonth:1;
  if(p[1]<sm)y-=1;
  return Array.from({length:12},(_,i)=>{const m0=sm-1+i;return `${y+Math.floor(m0/12)}-${String(m0%12+1).padStart(2,'0')}`;});
}
// Maandwaarde uit de History van de agent is "volledig" als de laatste stand uit het laatste uur van die maand komt (zelfde regel als de bestaande prognose).
const endOfMonth=(stamp,key)=>{const t=Date.parse(stamp||'');return Number.isFinite(t)&&dateKey(t).startsWith(key)&&!dateKey(t+3600000).startsWith(key);};
// Werkelijke maandkosten uit twee bronnen. history: History.data.months. user: {"YYYY-MM":{electricity,gas,fixed?}} (opgegeven door de eigenaar, bv. uit een jaaroverzicht).
// Gemeten waarden gaan voor opgegeven waarden. Ontbrekende onderdelen maken de maand onvolledig (nooit stilzwijgend nul).
function monthActuals({history={},user={},gasConfigured=true,fixedMonthlyEur=0,fixedIncluded=false,fixedKnown=false}){
  const out={};
  for(const key of new Set([...Object.keys(history),...Object.keys(user)])){
    if(!KEY.test(key))continue;
    const h=history[key]||{},u=user[key]||{};
    const eH=num(h.electricityMonth),eOk=eH!==null&&endOfMonth(h.electricityMonthAt,key),gH=num(h.gasMonth),gOk=gH!==null&&endOfMonth(h.gasMonthAt,key);
    const elec=eOk?eH:num(u.electricity),gas=gOk?gH:num(u.gas),srcE=eOk?'gemeten':(elec!==null?'opgegeven':null),srcG=gOk?'gemeten':(gas!==null?'opgegeven':null);
    const missing=[];
    if(elec===null)missing.push('elektriciteit');
    if(gasConfigured&&gas===null)missing.push('gas');
    let fixed=0;
    if(!fixedIncluded){const f=num(u.fixed)??(fixedKnown?fixedMonthlyEur:null);if(f===null)missing.push('vaste kosten');else fixed=f;}
    out[key]={electricityEur:elec,gasEur:gas,fixedEur:fixedIncluded?0:fixed,complete:missing.length===0,missing,
      totalEur:missing.length===0?(elec??0)+(gas??0)+fixed:null,source:srcE&&(srcG||!gasConfigured)?(srcE==='gemeten'&&(srcG==='gemeten'||!gasConfigured)?'gemeten':srcE===srcG?'opgegeven':'gemeten+opgegeven'):'onvolledig'};
  }
  return out;
}
// Seizoensverdeling (12 aandelen die samen 1 zijn). Alleen uit volledige maanden met alle 12 kalendermaanden, of een opgegeven profiel (12 positieve getallen).
function seasonalShares({actuals,userProfile=null,fixedMonthlyForShare=0}){
  if(Array.isArray(userProfile)){
    const v=userProfile.map(num);
    if(v.length===12&&v.every(x=>x!==null&&x>0)){const s=v.reduce((a,b)=>a+b,0);return {source:'user',label:'seizoensprofiel opgegeven door de eigenaar',shares:v.map(x=>x/s),monthsUsed:null};}
    return {source:'flat',label:'gelijkmatig: opgegeven profiel is ongeldig (12 positieve getallen nodig)',shares:Array(12).fill(1/12),monthsUsed:0,invalidUserProfile:true};
  }
  const byMonth=Array.from({length:12},()=>[]);let used=0;
  for(const [key,a] of Object.entries(actuals)){if(!a.complete)continue;byMonth[Number(key.slice(5))-1].push(a.totalEur-a.fixedEur);used++;}
  if(byMonth.every(x=>x.length>0)){
    const avg=byMonth.map(x=>x.reduce((a,b)=>a+b,0)/x.length),pos=avg.map(x=>Math.max(0,x)),s=pos.reduce((a,b)=>a+b,0);
    if(s>0)return {source:'own_history',label:`eigen historie (${used} volledige maand(en), alle 12 kalendermaanden)`,shares:pos.map(x=>x/s),monthsUsed:used};
  }
  return {source:'flat',label:`gelijkmatig: geen seizoensprofiel beschikbaar (${used} volledige maand(en); 12 verschillende kalendermaanden nodig). Dit is geen werkelijk seizoenspatroon.`,shares:Array(12).fill(1/12),monthsUsed:used};
}
const sd=a=>{if(a.length<2)return null;const m=a.reduce((x,y)=>x+y,0)/a.length;return Math.sqrt(a.reduce((x,y)=>x+(y-m)**2,0)/(a.length-1));};
// Hoofdfunctie.
// input: {now, annualBudgetEur, startMonth, history, userActuals, userProfile, gasConfigured, fixedMonthlyEur, fixedIncluded, fixedKnown, advancesByMonth, advanceMonthlyEur,
//         current:{toDateEur, projectedEur}}   (current = lopende maand; projectedEur is een schatting van de bestaande prognose)
function seasonalBudget(input){
  const {now,annualBudgetEur,startMonth=1,history={},userActuals={},userProfile=null,gasConfigured=true,fixedMonthlyEur=0,fixedIncluded=false,fixedKnown=false,advancesByMonth={},advanceMonthlyEur=null,current=null}=input||{};
  const annual=num(annualBudgetEur);
  if(!Number.isFinite(now)||annual===null||annual<=0)return {status:'not_configured',reason:'jaarbudget of tijd ontbreekt'};
  const keys=budgetYearKeys(now,startMonth),nowKey=dateKey(now).slice(0,7);
  const actuals=monthActuals({history,user:userActuals,gasConfigured,fixedMonthlyEur,fixedIncluded,fixedKnown});
  const prof=seasonalShares({actuals,userProfile});
  const fixedAnnual=!fixedIncluded&&fixedKnown?fixedMonthlyEur*12:0;
  const warnings=[];
  if(prof.source==='flat')warnings.push(prof.label);
  if(!fixedIncluded&&!fixedKnown)warnings.push('Vaste kosten onbekend: maanden zijn onvolledig tot je fixed_monthly_eur of fixed_costs_included instelt.');
  const adv=k=>{const v=num(advancesByMonth[k]);return v!==null?{eur:v,source:'opgegeven per maand'}:(num(advanceMonthlyEur)!==null?{eur:num(advanceMonthlyEur),source:'vast termijnbedrag'}:{eur:null,source:null});};
  const rows=[];let cumBudget=0,cumActual=0,cumAdvance=0,cumAdvanceKnown=true,incomplete=false,devCum=0,settleCum=0,settleOk=true;
  keys.forEach((key,i)=>{
    const share=prof.shares[Number(key.slice(5))-1],budget=fixedAnnual/12+(annual-fixedAnnual)*share,a=actuals[key],past=key<nowKey,isCurrent=key===nowKey;
    let status,actual=null,source=null,missing=[];
    if(past){if(a&&a.complete){status='actual';actual=a.totalEur;source=a.source;}else{status='missing';missing=a?a.missing:['alle onderdelen'];incomplete=true;}}
    else if(isCurrent)status='current';else status='future';
    const advance=adv(key);
    cumBudget+=budget;
    const row={month:key,status,budgetEur:r2(budget),budgetLabel:prof.source==='flat'?'gelijkmatig (geen seizoensdata)':prof.source==='user'?'opgegeven profiel':'eigen seizoensprofiel',
      actualEur:r2(actual),actualSource:source,missing,deviationEur:actual===null?null:r2(actual-budget)};
    if(status==='actual'){devCum+=actual-budget;cumActual+=actual;}
    row.cumulativeBudgetEur=r2(cumBudget);row.cumulativeActualEur=incomplete?null:(i===0||status!=='future'?r2(cumActual):null);
    row.cumulativeDeviationEur=r2(devCum);row.cumulativeComplete=!incomplete;
    row.advanceEur=advance.eur;row.advanceSource=advance.source;
    // Verrekeningsstand: alleen over maanden waarvan zowel kosten als voorschot bekend zijn.
    if(status==='actual'&&advance.eur!==null){settleCum+=advance.eur-actual;}else if(status==='actual')settleOk=false;
    row.settlementBalanceEur=status==='actual'&&settleOk?r2(settleCum):null;
    if(isCurrent&&current){row.currentToDateEur=r2(num(current.toDateEur));row.projectedEur=r2(num(current.projectedEur));row.projectedLabel='schatting uit de bestaande prognose';}
    rows.push(row);
  });
  const act=rows.filter(r=>r.status==='actual'),ytdActual=act.reduce((s,r)=>s+r.actualEur,0),ytdBudget=act.reduce((s,r)=>s+r.budgetEur,0);
  const cur=rows.find(r=>r.status==='current'),curProj=cur&&Number.isFinite(cur.projectedEur)?cur.projectedEur:null;
  const rest=rows.filter(r=>r.status==='future'||r.status==='missing'||r.status==='current');
  const restBudget=rest.reduce((s,r)=>s+(r.status==='current'&&curProj!==null?curProj:r.budgetEur),0);
  const atBudgetPace=ytdActual+restBudget;
  let atCurrentPace=null,range=null;
  const ratios=act.filter(r=>r.budgetEur>0).map(r=>r.actualEur/r.budgetEur);
  // Tempo-schatting alleen als zij verdedigbaar is: genoeg maanden, geen ontbrekende verstreken maanden en een ECHT seizoensprofiel (bij een gelijkmatige verdeling zegt de verhouding
  // werkelijk/budget van zomermaanden niets over de wintermaanden).
  const paceOk=act.length>=3&&!incomplete&&prof.source!=='flat';
  if(paceOk&&ytdBudget>0){
    const ratio=ytdActual/ytdBudget,s=sd(ratios),rb=rest.reduce((x,r)=>x+r.budgetEur,0);
    atCurrentPace=ytdActual+rb*ratio;if(s!==null)range=[r2(ytdActual+rb*Math.max(0,ratio-s)),r2(ytdActual+rb*(ratio+s))];
  }
  const expected=atCurrentPace??atBudgetPace,remaining=rest.length;
  const currentAdvance=num(advanceMonthlyEur);
  const confidence=act.length>=3&&!incomplete&&prof.source!=='flat'?'medium':'low';
  if(incomplete)warnings.push('Voor sommige verstreken maanden ontbreken werkelijke kosten: het verwachte jaar is dan onzeker (ontbrekende maanden zijn tegen budget meegeteld).');
  if(!paceOk)warnings.push('Geen tempo-schatting en geen bandbreedte: daarvoor zijn minstens 3 volledige maanden, geen ontbrekende verstreken maanden en een echt seizoensprofiel nodig. Het verwachte jaar is werkelijk-tot-nu plus de rest volgens budget.');
  return {status:'ok',kind:'estimate',year:{from:keys[0],to:keys[11]},annualBudgetEur:r2(annual),averageMonthlyBudgetEur:r2(annual/12),profile:{source:prof.source,label:prof.label},rows,
    summary:{actualMonths:act.length,ytdActualEur:r2(ytdActual),ytdBudgetEur:r2(ytdBudget),ytdDeviationEur:r2(ytdActual-ytdBudget),missingMonths:rows.filter(r=>r.status==='missing').map(r=>r.month),
      expectedYearEur:r2(expected),expectedYearBasis:atCurrentPace!==null?'actual_plus_current_pace':'actual_plus_budget',expectedYearAtBudgetPaceEur:r2(atBudgetPace),expectedYearAtCurrentPaceEur:r2(atCurrentPace),expectedYearRangeEur:range,
      requiredAverageInstallmentEur:r2(expected/12),requiredAverageInstallmentLabel:'gemiddeld maandbedrag waarmee het verwachte jaar in balans komt (schatting)',
      toStayInBudgetPerMonthEur:remaining>0?r2((annual-ytdActual)/remaining):null,currentAdvanceEur:r2(currentAdvance),advanceGapPerMonthEur:currentAdvance!==null?r2(expected/12-currentAdvance):null,
      settlementBalanceEur:rows.filter(r=>r.settlementBalanceEur!==null).at(-1)?.settlementBalanceEur??null,confidence},
    warnings,notes:['Werkelijke kosten zijn elektriciteit (netto, inclusief EV-laden en zonnepanelen) plus gas plus vaste kosten (alleen als die niet al in de sensoren zitten). EV en zonnepanelen worden nooit apart opgeteld.',
      'Voorschotten zijn betaalde termijnen en geen kosten. De verrekeningsstand (voorschot min werkelijke kosten) is iets anders dan de afwijking van het budget.',
      'Dit zijn schattingen; ze vervangen de jaarafrekening van de leverancier niet.']};
}
module.exports={budgetYearKeys,monthActuals,seasonalShares,seasonalBudget,endOfMonth};
