'use strict';
// Seizoensgebonden jaarbudget (0.5.0-beta.3). Het maanddoel (bv. € 200) is een GEMIDDELD jaarbudget (€ 2.400 = 12 x), geen harde maandgrens. Zuivere functies; geen HA, geen opslag, geen servicecalls.
//  * Seizoensverdeling: een instelbaar VOORLOPIG profiel (algemene aanname, ge­label als zodanig; of een door de eigenaar opgegeven profiel) dat per kalendermaand geleidelijk wordt bijgesteld met echte,
//    volledige maanden (Bayesiaans gemiddelde met één pseudo-waarneming). De 12 maandbudgetten vormen in hele centen EXACT het jaarbudget.
//  * Geen dubbeltelling: werkelijke kosten = elektriciteit (netto, dus inclusief EV-laden en zonnepanelen) + gas + vaste kosten (alleen als die niet al in de sensoren zitten).
//  * Herkomst per maand: gemeten > opgegeven door de eigenaar > import uit langetermijnstatistieken. Maanden vóór de start van het huidige contract tellen niet mee (ander contract).
//  * Voorschotten (betaald) en werkelijke kosten zijn gescheiden; hun verschil is een verrekeningsstand. Een groene status bestaat alleen als de essentiële gegevens compleet zijn.
const {dateKey}=require('../energy/time.cjs');
const num=v=>typeof v==='number'?(Number.isFinite(v)?v:null):(typeof v==='string'&&v.trim()!==''&&Number.isFinite(Number(v.replace(',','.')))?Number(v.replace(',','.')):null);
const KEY=/^\d{4}-(0[1-9]|1[0-2])$/;
const r2=x=>x===null||x===undefined?null:Math.round(x*100)/100;
// Voorlopig profiel (januari t/m december): verhouding van de energiekosten van een Nederlandse woning met gasverwarming. ALGEMENE AANNAME, geen meting van deze woning; wordt per maand bijgesteld met eigen gegevens.
const PROVISIONAL_PROFILE=Object.freeze([13.5,12,10.5,7,5.5,4.5,4,4,5,7.5,11,14]);
function budgetYearKeys(now,startMonth=1){
  const p=dateKey(now).split('-').map(Number);let y=p[0];const sm=Number.isInteger(startMonth)&&startMonth>=1&&startMonth<=12?startMonth:1;
  if(p[1]<sm)y-=1;
  return Array.from({length:12},(_,i)=>{const m0=sm-1+i;return `${y+Math.floor(m0/12)}-${String(m0%12+1).padStart(2,'0')}`;});
}
const endOfMonth=(stamp,key)=>{const t=Date.parse(stamp||'');return Number.isFinite(t)&&dateKey(t).startsWith(key)&&!dateKey(t+3600000).startsWith(key);};
// Werkelijke maandkosten. history: History.data.months (gemeten). user: opgegeven door de eigenaar. imported: uit langetermijnstatistieken. contractStart: 'YYYY-MM' (maanden ervoor = ander contract).
function monthActuals({history={},user={},imported={},gasConfigured=true,fixedMonthlyEur=0,fixedIncluded=false,fixedKnown=false,contractStart=null}){
  const out={};
  for(const key of new Set([...Object.keys(history),...Object.keys(user),...Object.keys(imported)])){
    if(!KEY.test(key))continue;
    const h=history[key]||{},u=user[key]||{},im=imported[key]||{};
    const eH=num(h.electricityMonth),eOk=eH!==null&&endOfMonth(h.electricityMonthAt,key),gH=num(h.gasMonth),gOk=gH!==null&&endOfMonth(h.gasMonthAt,key);
    const pick=(measured,okFlag,own,imp)=>okFlag?{v:measured,s:'gemeten'}:(own!==null?{v:own,s:'opgegeven'}:(imp!==null?{v:imp,s:'import'}:{v:null,s:null}));
    const E=pick(eH,eOk,num(u.electricity),num(im.electricityEur)),G=pick(gH,gOk,num(u.gas),num(im.gasEur));
    const missing=[];
    if(E.v===null)missing.push('elektriciteit');
    if(gasConfigured&&G.v===null)missing.push('gas');
    let fixed=0;
    if(!fixedIncluded){const f=num(u.fixed)??(fixedKnown?fixedMonthlyEur:null);if(f===null)missing.push('vaste kosten');else fixed=f;}
    const sources=[...new Set([E.s,gasConfigured?G.s:null].filter(Boolean))];
    out[key]={electricityEur:E.v,gasEur:G.v,fixedEur:fixedIncluded?0:fixed,complete:missing.length===0,missing,otherContract:contractStart!==null&&key<contractStart,
      totalEur:missing.length===0?(E.v??0)+(G.v??0)+fixed:null,source:sources.length?sources.join('+'):'onvolledig'};
  }
  return out;
}
// Seizoensverdeling: prior (opgegeven of voorlopig) bijgesteld met volledige eigen maanden van het HUIDIGE contract. Per kalendermaand k waarnemingen; één pseudo-waarneming voor de prior.
function seasonalShares({actuals,userProfile=null,historyProfile=null}){
  let prior=PROVISIONAL_PROFILE.slice(),priorSource='provisional',invalid=false;
  if(Array.isArray(userProfile)){const v=userProfile.map(num);if(v.length===12&&v.every(x=>x!==null&&x>0)){prior=v;priorSource='user';}else invalid=true;}
  if(priorSource==='provisional'&&Array.isArray(historyProfile)){const v=historyProfile.map(num);if(v.length===12&&v.every(x=>x!==null&&x>0)){prior=v;priorSource='history';}}
  const ps=prior.reduce((a,b)=>a+b,0),priorShare=prior.map(x=>x/ps);
  const obs=Array.from({length:12},()=>[]);let used=0;
  for(const [key,a] of Object.entries(actuals)){if(!a.complete||a.otherContract)continue;obs[Number(key.slice(5))-1].push(a.totalEur-a.fixedEur);used++;}
  const seen=obs.map((o,i)=>o.length?i:-1).filter(i=>i>=0);
  let shares=priorShare;
  if(seen.length){
    const S=seen.reduce((s,i)=>s+obs[i].reduce((a,b)=>a+b,0)/obs[i].length,0)/seen.reduce((s,i)=>s+priorShare[i],0);       // schaal: jaarbedrag dat past bij het eigen niveau
    if(S>0){
      const post=priorShare.map((p,i)=>{const k=obs[i].length;if(!k)return p;const own=Math.max(0,obs[i].reduce((a,b)=>a+b,0)/k)/S;return (k*own+1*p)/(k+1);});
      const t=post.reduce((a,b)=>a+b,0);shares=post.map(x=>x/t);
    }
  }
  const distinct=seen.length;
  const stage=distinct>=12?'own_year':distinct>=3?'refining':priorSource==='history'?'history':'provisional';
  const priorText=priorSource==='user'?'seizoensprofiel opgegeven door de eigenaar':priorSource==='history'?'seizoensverdeling uit 12 maanden eigen verbruik (stroom en gas, met aangenomen prijzen)':'voorlopig profiel (algemene aanname voor een woning met gasverwarming, geen meting van deze woning)';
  const label=distinct===0?priorText+'; nog geen eigen maanden verwerkt':`${priorText}, bijgesteld met ${used} eigen volledige maand(en) uit ${distinct} kalendermaand(en)`+(distinct>=12?' (eigen jaarpatroon)':'');
  return {source:stage==='own_year'?'own_history':stage==='refining'?'refining':priorSource==='user'?'user':priorSource==='history'?'usage_history':'provisional',stage,priorSource,label,shares,monthsUsed:used,distinctMonths:distinct,invalidUserProfile:invalid,measured:distinct>0};
}
// Verdeelt `totalCents` over gewichten met de grootste-restmethode: de som is exact.
function allocateCents(totalCents,weights){
  const s=weights.reduce((a,b)=>a+b,0),raw=weights.map(w=>totalCents*w/s),base=raw.map(Math.floor);let left=totalCents-base.reduce((a,b)=>a+b,0);
  raw.map((x,i)=>[x-Math.floor(x),i]).sort((a,b)=>b[0]-a[0]||a[1]-b[1]).forEach(([,i])=>{if(left>0){base[i]++;left--;}});
  return base;
}
const sd=a=>{if(a.length<2)return null;const m=a.reduce((x,y)=>x+y,0)/a.length;return Math.sqrt(a.reduce((x,y)=>x+(y-m)**2,0)/(a.length-1));};
// input: {now,annualBudgetEur,startMonth,history,userActuals,imported,userProfile,gasConfigured,fixedMonthlyEur,fixedIncluded,fixedKnown,advancesByMonth,advanceMonthlyEur,contractStart,current:{toDateEur,projectedEur}}
function seasonalBudget(input){
  const {now,annualBudgetEur,startMonth=1,history={},userActuals={},imported={},userProfile=null,historyProfile=null,gasConfigured=true,fixedMonthlyEur=0,fixedIncluded=false,fixedKnown=false,advancesByMonth={},advanceMonthlyEur=null,contractStart=null,current=null}=input||{};
  const annual=num(annualBudgetEur);
  if(!Number.isFinite(now)||annual===null||annual<=0)return {status:'not_configured',reason:'jaarbudget of tijd ontbreekt'};
  const keys=budgetYearKeys(now,startMonth),nowKey=dateKey(now).slice(0,7);
  const actuals=monthActuals({history,user:userActuals,imported,gasConfigured,fixedMonthlyEur,fixedIncluded,fixedKnown,contractStart});
  const prof=seasonalShares({actuals,userProfile,historyProfile});
  const fixedAnnual=!fixedIncluded&&fixedKnown?fixedMonthlyEur*12:0;
  // Maandbudgetten in hele centen: vast deel gelijk, variabel deel naar seizoensaandeel; de som is exact het jaarbudget.
  const annualCents=Math.round(annual*100),fixedCents=Math.min(annualCents,Math.round(fixedAnnual*100)),fixedPer=allocateCents(fixedCents,Array(12).fill(1)),varPer=allocateCents(annualCents-fixedCents,keys.map(k=>prof.shares[Number(k.slice(5))-1]));
  const budgets=keys.map((_,i)=>(fixedPer[i]+varPer[i])/100);
  const warnings=[];
  if(prof.invalidUserProfile)warnings.push('Het opgegeven seizoensprofiel is ongeldig (12 positieve getallen nodig): het voorlopige profiel is gebruikt.');
  if(prof.stage==='provisional')warnings.push('Seizoensverdeling is voorlopig: '+prof.label+'.');
  if(prof.stage==='history'||prof.source==='usage_history')warnings.push('Seizoensverdeling is afgeleid van je eigen verbruik (kWh en m³) met aangenomen prijzen; bedragen komen pas uit echte kosten.');
  if(!fixedIncluded&&!fixedKnown)warnings.push('Vaste kosten onbekend: maanden zijn onvolledig tot je fixed_monthly_eur of fixed_costs_included instelt.');
  const adv=k=>{const v=num(advancesByMonth[k]);return v!==null?{eur:v,source:'opgegeven per maand'}:(num(advanceMonthlyEur)!==null&&num(advanceMonthlyEur)>0?{eur:num(advanceMonthlyEur),source:'vast termijnbedrag'}:{eur:null,source:null});};
  const rows=[];let cumBudget=0,cumActual=0,incomplete=false,devCum=0,settleCum=0,settleOk=true;
  keys.forEach((key,i)=>{
    const budget=budgets[i],a=actuals[key],past=key<nowKey,isCurrent=key===nowKey;
    let status,actual=null,source=null,missing=[];
    if(contractStart&&key<contractStart)status='other_contract';
    else if(past){if(a&&a.complete){status='actual';actual=a.totalEur;source=a.source;}else{status='missing';missing=a?a.missing:['alle onderdelen'];incomplete=true;}}
    else if(isCurrent)status='current';else status='future';
    const advance=adv(key);cumBudget+=budget;
    const row={month:key,status,budgetEur:r2(budget),budgetLabel:prof.stage==='provisional'?'voorlopig':prof.stage==='history'?'uit eigen verbruik':prof.stage==='refining'?'bijgesteld met eigen data':'eigen patroon',actualEur:r2(actual),actualSource:source,missing,deviationEur:actual===null?null:r2(actual-budget)};
    if(status==='actual'){devCum+=actual-budget;cumActual+=actual;}
    row.cumulativeBudgetEur=r2(cumBudget);row.cumulativeActualEur=incomplete?null:(status!=='future'?r2(cumActual):null);row.cumulativeDeviationEur=r2(devCum);row.cumulativeComplete=!incomplete;
    row.advanceEur=advance.eur;row.advanceSource=advance.source;
    if(status==='actual'&&advance.eur!==null)settleCum+=advance.eur-actual;else if(status==='actual')settleOk=false;
    row.settlementBalanceEur=status==='actual'&&settleOk?r2(settleCum):null;
    if(isCurrent&&current){row.currentToDateEur=r2(num(current.toDateEur));row.projectedEur=r2(num(current.projectedEur));row.projectedLabel='schatting uit de bestaande prognose';}
    rows.push(row);
  });
  const act=rows.filter(r=>r.status==='actual'),ytdActual=act.reduce((s,r)=>s+r.actualEur,0),ytdBudget=act.reduce((s,r)=>s+r.budgetEur,0);
  const cur=rows.find(r=>r.status==='current'),curProj=cur&&Number.isFinite(cur.projectedEur)?cur.projectedEur:null;
  const rest=rows.filter(r=>r.status==='future'||r.status==='missing'||r.status==='current'),other=rows.filter(r=>r.status==='other_contract');
  const restBudget=rest.reduce((s,r)=>s+(r.status==='current'&&curProj!==null?curProj:r.budgetEur),0);
  // Maanden van een ander contract zijn geen kosten van dit contract: het "verwachte jaar" is dan het contractjaar tot nu plus de rest, zonder die maanden.
  const atBudgetPace=ytdActual+restBudget;
  const paceOk=act.length>=3&&!incomplete&&prof.stage!=='provisional';
  let atCurrentPace=null,range=null;
  const ratios=act.filter(r=>r.budgetEur>0).map(r=>r.actualEur/r.budgetEur);
  if(paceOk&&ytdBudget>0){const ratio=ytdActual/ytdBudget,s=sd(ratios),rb=rest.reduce((x,r)=>x+r.budgetEur,0);atCurrentPace=ytdActual+rb*ratio;if(s!==null)range=[r2(ytdActual+rb*Math.max(0,ratio-s)),r2(ytdActual+rb*(ratio+s))];}
  const expected=atCurrentPace??atBudgetPace,remaining=rest.length,currentAdvance=num(advanceMonthlyEur)>0?num(advanceMonthlyEur):null;
  const confidence=act.length>=3&&!incomplete&&prof.stage!=='provisional'?'medium':'low';
  if(other.length)warnings.push(`${other.length} maand(en) vóór de start van het huidige contract (${contractStart}) tellen niet mee: ander contract.`);
  if(incomplete)warnings.push('Voor sommige verstreken maanden ontbreken werkelijke kosten: het verwachte jaar is dan onzeker (ontbrekende maanden zijn tegen budget meegeteld).');
  if(!paceOk)warnings.push('Geen tempo-schatting en geen bandbreedte: daarvoor zijn minstens 3 volledige maanden, geen ontbrekende verstreken maanden en een bijgesteld seizoensprofiel nodig. Het verwachte jaar is werkelijk-tot-nu plus de rest volgens budget.');
  // Status: nooit groen als essentiële gegevens ontbreken.
  const essentialMissing=[];
  if(!fixedIncluded&&!fixedKnown)essentialMissing.push('vaste kosten onbekend');
  if(incomplete)essentialMissing.push('werkelijke kosten van verstreken maanden ontbreken');
  if(act.length===0)essentialMissing.push('nog geen volledige maand met werkelijke kosten');
  let level,levelReason;
  if(essentialMissing.length){level='unknown';levelReason='Niet te beoordelen: '+essentialMissing.join('; ')+'.';}
  else if(confidence==='low'){level='indicative';levelReason='Indicatief: te weinig volledige maanden of een voorlopig seizoensprofiel.';}
  else if(expected<=annual){level='ok';levelReason='Het verwachte jaar blijft binnen het jaarbudget.';}
  else if(expected<=annual*1.05){level='watch';levelReason='Het verwachte jaar overschrijdt het jaarbudget met minder dan 5%.';}
  else{level='over';levelReason='Het verwachte jaar overschrijdt het jaarbudget met meer dan 5%.';}
  let installment;
  if(level==='unknown'||level==='indicative')installment={verdict:'not_assessable',text:`Nog niet te beoordelen of € ${r2(annual/12).toLocaleString('nl-NL')} per maand realistisch is: ${level==='unknown'?essentialMissing.join('; '):'te weinig eigen gegevens'}.`};
  else if(range&&range[1]<=annual)installment={verdict:'realistic',text:'Een gemiddeld termijnbedrag van € '+r2(annual/12)+' lijkt realistisch (ook aan de bovenkant van de bandbreedte).'};
  else if(range&&range[0]>annual)installment={verdict:'too_low',text:'Een gemiddeld termijnbedrag van € '+r2(annual/12)+' lijkt te laag: ook de onderkant van de bandbreedte komt boven het jaarbudget.'};
  else installment={verdict:'uncertain',text:'Of € '+r2(annual/12)+' per maand volstaat is onzeker: het verwachte jaar is € '+r2(expected)+'.'};
  return {status:'ok',kind:'estimate',year:{from:keys[0],to:keys[11]},annualBudgetEur:r2(annual),averageMonthlyBudgetEur:r2(annual/12),budgetSumCheckEur:r2(budgets.reduce((a,b)=>a+b,0)),
    profile:{source:prof.source,stage:prof.stage,label:prof.label,monthsUsed:prof.monthsUsed,distinctMonths:prof.distinctMonths,shares:prof.shares.map(x=>Math.round(x*10000)/10000)},rows,
    summary:{actualMonths:act.length,ytdActualEur:r2(ytdActual),ytdBudgetEur:r2(ytdBudget),ytdDeviationEur:r2(ytdActual-ytdBudget),missingMonths:rows.filter(r=>r.status==='missing').map(r=>r.month),otherContractMonths:other.map(r=>r.month),
      expectedYearEur:r2(expected),expectedYearBasis:atCurrentPace!==null?'actual_plus_current_pace':'actual_plus_budget',expectedYearAtBudgetPaceEur:r2(atBudgetPace),expectedYearAtCurrentPaceEur:r2(atCurrentPace),expectedYearRangeEur:range,
      requiredAverageInstallmentEur:r2(expected/12),requiredAverageInstallmentLabel:'gemiddeld maandbedrag waarmee het verwachte jaar in balans komt (schatting)',
      toStayInBudgetPerMonthEur:remaining>0?r2((annual-ytdActual)/remaining):null,currentAdvanceEur:r2(currentAdvance),advanceGapPerMonthEur:currentAdvance!==null?r2(expected/12-currentAdvance):null,
      settlementBalanceEur:rows.filter(r=>r.settlementBalanceEur!==null).at(-1)?.settlementBalanceEur??null,confidence,level,levelReason,essentialMissing,installment},
    warnings,notes:['Werkelijke kosten zijn elektriciteit (netto, inclusief EV-laden en zonnepanelen) plus gas plus vaste kosten (alleen als die niet al in de sensoren zitten). EV en zonnepanelen worden nooit apart opgeteld.',
      'Voorschotten zijn betaalde termijnen en geen kosten. De verrekeningsstand (voorschot min werkelijke kosten) is iets anders dan de afwijking van het budget.',
      'Dit zijn schattingen; ze vervangen de jaarafrekening van de leverancier niet.']};
}
module.exports={PROVISIONAL_PROFILE,budgetYearKeys,monthActuals,seasonalShares,allocateCents,seasonalBudget,endOfMonth};
