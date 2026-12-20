'use strict';
// Seizoensgebonden jaarbudget (Energy Agent Beta). Synthetische maandgegevens; geen HA.
const test=require('node:test');
const assert=require('node:assert/strict');
const B=require('../agent/predictive/seasonal-budget.cjs');
const NOW=Date.parse('2026-12-20T10:00:00Z');
const eom=key=>{const [y,m]=key.split('-').map(Number);return [21,22].map(h=>new Date(Date.UTC(y,m,0,h,30)).toISOString()).find(s=>B.endOfMonth(s,key));};      // 23:30 lokale tijd op de laatste dag (zomer- of wintertijd)
const hist=(rows)=>Object.fromEntries(Object.entries(rows).map(([k,[e,g]])=>[k,{electricityMonth:e,electricityMonthAt:eom(k),gasMonth:g,gasMonthAt:eom(k)}]));
const base=(o={})=>({now:NOW,annualBudgetEur:2400,gasConfigured:true,fixedKnown:true,fixedMonthlyEur:30,fixedIncluded:false,...o});

test('maanddoel is een gemiddelde: zonder seizoensdata gelijkmatig verdeeld en zo gelabeld', () => {
  const r=B.seasonalBudget(base());
  assert.equal(r.averageMonthlyBudgetEur,200);assert.equal(r.profile.source,'flat');assert.match(r.profile.label,/geen seizoensprofiel/);
  assert.ok(r.rows.every(x=>x.budgetEur===200));assert.ok(r.warnings.some(w=>/geen seizoensprofiel|gelijkmatig/.test(w)));
  assert.equal(r.rows.length,12);assert.equal(r.rows[0].month,'2026-01');assert.equal(r.rows[11].month,'2026-12');
});
test('onvolledige historie (minder dan 12 kalendermaanden) levert GEEN verzonnen seizoensprofiel', () => {
  const r=B.seasonalBudget(base({history:hist({'2026-10':[90,60],'2026-11':[100,120]})}));
  assert.equal(r.profile.source,'flat');assert.equal(r.summary.actualMonths,2);
});
test('met alle 12 kalendermaanden eigen historie ontstaat een eigen profiel dat het jaarbudget exact verdeelt', () => {
  const rows={};for(let m=1;m<=12;m++){const k=`2025-${String(m).padStart(2,'0')}`;rows[k]=[80,[1,2,12].includes(m)?200:20];}
  const r=B.seasonalBudget(base({history:hist(rows),fixedMonthlyEur:30}));
  assert.equal(r.profile.source,'own_history');
  const total=r.rows.reduce((s,x)=>s+x.budgetEur,0);assert.ok(Math.abs(total-2400)<0.2,String(total));
  const jan=r.rows[0].budgetEur,jul=r.rows[6].budgetEur;assert.ok(jan>jul+50,'winter duurder dan zomer: '+jan+' vs '+jul);
  assert.ok(r.rows.every(x=>x.budgetEur>=30),'vaste kosten blijven in elke maand');
});
test('een door de eigenaar opgegeven profiel wordt gebruikt en gelabeld; een ongeldig profiel valt terug op gelijkmatig', () => {
  const ok=B.seasonalBudget(base({userProfile:[3,3,2,2,1,1,1,1,1,2,3,3],fixedMonthlyEur:0,fixedKnown:true}));assert.equal(ok.profile.source,'user');assert.ok(ok.rows[0].budgetEur>ok.rows[5].budgetEur);
  assert.ok(Math.abs(ok.rows.reduce((s,x)=>s+x.budgetEur,0)-2400)<0.2);
  assert.equal(B.seasonalBudget(base({userProfile:[1,2,3]})).profile.source,'flat');
  assert.equal(B.seasonalBudget(base({userProfile:[1,1,1,1,1,1,1,1,1,1,1,-1]})).profile.source,'flat');
});
test('werkelijke kosten tellen elektriciteit, gas en vaste kosten één keer; vaste kosten niet als ze al in de sensoren zitten', () => {
  const h=hist({'2026-11':[100,120]});
  assert.equal(B.seasonalBudget(base({history:h})).rows[10].actualEur,250);                                       // 100 + 120 + 30
  assert.equal(B.seasonalBudget(base({history:h,fixedIncluded:true})).rows[10].actualEur,220);                    // vast zit al in de sensoren
  const net=B.seasonalBudget(base({history:hist({'2026-11':[-15,120]}),fixedMonthlyEur:0}));assert.equal(net.rows[10].actualEur,105,'negatieve nettokosten (teruglevering) blijven kloppen');
});
test('ontbrekende onderdelen maken een maand onvolledig; nooit nul', () => {
  const noGas=B.seasonalBudget(base({history:{'2026-11':{electricityMonth:100,electricityMonthAt:eom('2026-11')}}}));
  assert.equal(noGas.rows[10].status,'missing');assert.deepEqual(noGas.rows[10].missing,['gas']);assert.equal(noGas.rows[10].actualEur,null);
  const noFixed=B.seasonalBudget({...base({history:hist({'2026-11':[100,120]})}),fixedKnown:false});assert.equal(noFixed.rows[10].status,'missing');assert.ok(noFixed.warnings.some(w=>/Vaste kosten onbekend/.test(w)));
  const stale=B.seasonalBudget(base({history:{'2026-11':{electricityMonth:100,electricityMonthAt:'2026-11-15T10:00:00Z',gasMonth:1,gasMonthAt:'2026-11-15T10:00:00Z'}}}));assert.equal(stale.rows[10].status,'missing','een stand uit het midden van de maand is geen maandtotaal');
  assert.equal(B.seasonalBudget(base({gasConfigured:false,history:{'2026-11':{electricityMonth:100,electricityMonthAt:eom('2026-11')}}})).rows[10].actualEur,130,'zonder gassensor volstaat elektriciteit plus vast');
});
test('opgegeven maandkosten vullen alleen gaten; gemeten waarden gaan voor en de herkomst is zichtbaar', () => {
  const r=B.seasonalBudget(base({history:hist({'2026-11':[100,120]}),userActuals:{'2026-11':{electricity:1,gas:1},'2026-09':{electricity:50,gas:10}}}));
  assert.equal(r.rows[10].actualEur,250);assert.equal(r.rows[10].actualSource,'gemeten');assert.equal(r.rows[8].actualEur,90);assert.equal(r.rows[8].actualSource,'opgegeven');
});
test('cumulatieve afwijking, verwacht jaar en benodigd termijnbedrag: zonder echt seizoensprofiel geen tempo-schatting', () => {
  const h=hist({'2026-08':[40,10],'2026-09':[60,20],'2026-10':[90,60],'2026-11':[100,120]});       // totalen 80, 110, 180, 250 (incl. vast 30)
  const r=B.seasonalBudget(base({history:h,advanceMonthlyEur:200}));
  assert.equal(r.summary.actualMonths,4);assert.equal(r.summary.ytdActualEur,620);assert.equal(r.summary.ytdBudgetEur,800);assert.equal(r.summary.ytdDeviationEur,-180);
  assert.equal(r.rows[10].cumulativeDeviationEur,-180);assert.equal(r.kind,'estimate');
  assert.equal(r.summary.expectedYearEur,620+200*8,'rest (inclusief ontbrekende maanden) tegen budget');assert.equal(r.summary.expectedYearBasis,'actual_plus_budget');
  assert.equal(r.summary.expectedYearRangeEur,null);assert.equal(r.summary.expectedYearAtCurrentPaceEur,null,'zomermaanden zeggen niets over de winter bij een gelijkmatige verdeling');
  assert.ok(r.summary.missingMonths.length>0&&r.summary.confidence==='low');
  assert.equal(r.summary.requiredAverageInstallmentEur,Math.round(r.summary.expectedYearEur/12*100)/100);
  assert.equal(r.summary.currentAdvanceEur,200);assert.ok(Number.isFinite(r.summary.advanceGapPerMonthEur));
});
test('met een echt profiel, genoeg maanden en geen ontbrekende maanden: tempo-schatting met bandbreedte', () => {
  const rows={};for(let m=1;m<=11;m++){const k=`2026-${String(m).padStart(2,'0')}`;rows[k]=[80+(m%3)*10,[1,2,3,11].includes(m)?150:15];}
  const prev={};for(let m=1;m<=12;m++)prev[`2025-${String(m).padStart(2,'0')}`]=[80,[1,2,3,11,12].includes(m)?150:15];
  const r=B.seasonalBudget(base({history:hist({...prev,...rows})}));
  assert.equal(r.profile.source,'own_history');assert.deepEqual(r.summary.missingMonths,[]);
  assert.equal(r.summary.expectedYearBasis,'actual_plus_current_pace');assert.ok(r.summary.expectedYearRangeEur[0]<=r.summary.expectedYearEur&&r.summary.expectedYearEur<=r.summary.expectedYearRangeEur[1]);assert.equal(r.summary.confidence,'medium');
});
test('minder dan 3 volledige maanden: geen bandbreedte en geen tempo-schatting', () => {
  const r=B.seasonalBudget(base({history:hist({'2026-10':[90,60],'2026-11':[100,120]})}));
  assert.equal(r.summary.expectedYearRangeEur,null);assert.equal(r.summary.expectedYearAtCurrentPaceEur,null);assert.equal(r.summary.expectedYearBasis,'actual_plus_budget');assert.ok(r.warnings.some(w=>/Geen tempo-schatting/.test(w)));
});
test('voorschotten zijn geen kosten: verrekeningsstand staat los van de afwijking van het budget', () => {
  const h=hist({'2026-10':[90,60],'2026-11':[100,120]});
  const r=B.seasonalBudget(base({history:h,advancesByMonth:{'2026-10':200,'2026-11':200}}));
  assert.equal(r.rows[9].actualEur,180);assert.equal(r.rows[9].advanceEur,200);assert.equal(r.rows[9].settlementBalanceEur,20);assert.equal(r.rows[10].settlementBalanceEur,-30);     // +20, daarna 200-250
  assert.equal(r.rows[10].cumulativeDeviationEur,30,'afwijking t.o.v. budget (200/maand): -20 + 50');
  assert.equal(r.summary.settlementBalanceEur,-30);
  const none=B.seasonalBudget(base({history:h}));assert.equal(none.rows[10].advanceEur,null);assert.equal(none.rows[10].settlementBalanceEur,null,'zonder voorschotgegevens geen verrekeningsstand');
});
test('lopende maand: schatting uit de bestaande prognose telt mee in het verwachte jaar en is gelabeld', () => {
  const r=B.seasonalBudget(base({current:{toDateEur:120,projectedEur:260}}));
  const cur=r.rows[11];assert.equal(cur.status,'current');assert.equal(cur.projectedEur,260);assert.match(cur.projectedLabel,/schatting/);
  const without=B.seasonalBudget(base());assert.equal(r.summary.expectedYearAtBudgetPaceEur-without.summary.expectedYearAtBudgetPaceEur,60);
});
test('boekjaar met afwijkende startmaand en ongeldige invoer', () => {
  assert.deepEqual(B.budgetYearKeys(Date.parse('2026-03-10T10:00:00Z'),7).slice(0,2),['2025-07','2025-08']);assert.equal(B.budgetYearKeys(Date.parse('2026-08-10T10:00:00Z'),7)[0],'2026-07');
  for(const bad of [{annualBudgetEur:0},{annualBudgetEur:null},{annualBudgetEur:'abc'},{now:undefined}])assert.equal(B.seasonalBudget({...base(),...bad}).status,'not_configured');
  assert.equal(B.seasonalBudget(base({annualBudgetEur:'2400'})).annualBudgetEur,2400);
});
test('de notities leggen uit dat EV-laden en zonnepanelen niet apart worden opgeteld en dat voorschotten geen kosten zijn', () => {
  const n=B.seasonalBudget(base()).notes.join(' ');assert.match(n,/EV en zonnepanelen worden nooit apart opgeteld/);assert.match(n,/Voorschotten zijn betaalde termijnen en geen kosten/);
});
