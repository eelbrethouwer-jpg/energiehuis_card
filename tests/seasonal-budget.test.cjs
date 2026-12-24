'use strict';
// Seizoensgebonden jaarbudget (beta.3): voorlopig instelbaar profiel dat geleidelijk met eigen data wordt bijgesteld. Herschreven t.o.v. beta.2 omdat de eigenaar nu EXPLICIET een voorlopig profiel vraagt
// (beta.2 gebruikte zonder data een gelijkmatige verdeling). Wat blijft: geen verzonnen "meting", herkomstlabels, geen dubbeltelling, voorschotten gescheiden, geen groene status zonder complete gegevens.
const test=require('node:test');
const assert=require('node:assert/strict');
const B=require('../agent/predictive/seasonal-budget.cjs');
const NOW=Date.parse('2026-12-20T10:00:00Z');
const eom=key=>{const [y,m]=key.split('-').map(Number);return [21,22].map(h=>new Date(Date.UTC(y,m,0,h,30)).toISOString()).find(s=>B.endOfMonth(s,key));};
const hist=rows=>Object.fromEntries(Object.entries(rows).map(([k,[e,g]])=>[k,{electricityMonth:e,electricityMonthAt:eom(k),gasMonth:g,gasMonthAt:eom(k)}]));
const base=(o={})=>({now:NOW,annualBudgetEur:2400,gasConfigured:true,fixedKnown:true,fixedMonthlyEur:30,fixedIncluded:false,...o});
const sum=r=>Math.round(r.rows.reduce((s,x)=>s+x.budgetEur*100,0))/100;

test('maanddoel is een gemiddelde: de 12 maandbudgetten vormen in hele centen EXACT het jaarbudget, ook met vaste kosten en oneven bedragen', () => {
  for(const annual of [2400,2399.99,1234.57,3333.33]){const r=B.seasonalBudget(base({annualBudgetEur:annual}));assert.equal(sum(r),Math.round(annual*100)/100,String(annual));assert.equal(r.budgetSumCheckEur,Math.round(annual*100)/100);}
  const r=B.seasonalBudget(base());assert.equal(r.averageMonthlyBudgetEur,200);assert.ok(r.rows.every(x=>x.budgetEur>=30),'vaste kosten staan in elke maand');
});
test('zonder eigen data: voorlopig profiel (winter duurder dan zomer), gelabeld als algemene aanname', () => {
  const r=B.seasonalBudget(base());assert.equal(r.profile.stage,'provisional');assert.match(r.profile.label,/voorlopig profiel.*geen meting van deze woning/);
  const jan=r.rows[0].budgetEur,jul=r.rows[6].budgetEur;assert.ok(jan>jul*2,`winter ${jan} vs zomer ${jul}`);assert.ok(r.warnings.some(w=>/voorlopig/.test(w)));assert.equal(r.rows[0].budgetLabel,'voorlopig');
});
test('instelbaar: een opgegeven profiel vervangt het voorlopige; een ongeldig profiel valt terug met melding', () => {
  const ok=B.seasonalBudget(base({userProfile:[3,3,2,2,1,1,1,1,1,2,3,3],fixedMonthlyEur:0}));assert.equal(ok.profile.source,'user');assert.match(ok.profile.label,/opgegeven door de eigenaar/);assert.equal(sum(ok),2400);
  const bad=B.seasonalBudget(base({userProfile:[1,2,3]}));assert.equal(bad.profile.stage,'provisional');assert.ok(bad.warnings.some(w=>/ongeldig/.test(w)));
});
test('geleidelijke verfijning: één eigen maand verschuift het profiel een beetje; meer maanden meer; 12 kalendermaanden geeft een eigen jaarpatroon', () => {
  const none=B.seasonalBudget(base()),one=B.seasonalBudget(base({history:hist({'2026-11':[300,300]})})),two=B.seasonalBudget(base({history:hist({'2026-11':[150,150],'2026-07':[30,30]})}));
  assert.equal(one.profile.stage,'provisional');assert.equal(one.profile.distinctMonths,1);assert.deepEqual(one.rows.map(r=>r.budgetEur),none.rows.map(r=>r.budgetEur),'één maand zegt iets over het niveau, niet over de vorm van het jaar');assert.equal(sum(one),2400);
  assert.equal(two.profile.distinctMonths,2);assert.notDeepEqual(two.rows.map(r=>r.budgetEur),none.rows.map(r=>r.budgetEur),'twee maanden verschuiven de verhouding licht');assert.ok(Math.abs(two.rows[6].budgetEur-none.rows[6].budgetEur)<none.rows[6].budgetEur*0.3,'geleidelijk, niet abrupt');assert.equal(sum(two),2400);
  const rows={};for(const m of [11,12,1,2,3,4])rows[`${m>6?2026:2027}-${String(m).padStart(2,'0')}`]=[80,m<=3||m>=11?150:30];
  const some=B.seasonalBudget(base({now:Date.parse('2027-05-10T10:00:00Z'),history:hist(rows)}));assert.equal(some.profile.stage,'refining');assert.match(some.profile.label,/bijgesteld met 6 eigen volledige maand/);
  const full={};for(let m=1;m<=12;m++)full[`2025-${String(m).padStart(2,'0')}`]=[80,[1,2,12].includes(m)?200:20];
  const year=B.seasonalBudget(base({history:hist(full)}));assert.equal(year.profile.stage,'own_year');assert.match(year.profile.label,/eigen jaarpatroon/);assert.equal(sum(year),2400);
});
test('werkelijke kosten: elektriciteit + gas + vast, één keer; vast niet bij fixedIncluded; netto negatieve kosten kloppen; ontbrekend is nooit nul', () => {
  const h=hist({'2026-11':[100,120]});assert.equal(B.seasonalBudget(base({history:h})).rows.find(r=>r.month==='2026-11').actualEur,250);
  assert.equal(B.seasonalBudget(base({history:h,fixedIncluded:true})).rows.find(r=>r.month==='2026-11').actualEur,220);
  assert.equal(B.seasonalBudget(base({history:hist({'2026-11':[-15,120]}),fixedMonthlyEur:0})).rows.find(r=>r.month==='2026-11').actualEur,105);
  const noGas=B.seasonalBudget(base({history:{'2026-11':{electricityMonth:100,electricityMonthAt:eom('2026-11')}}})).rows.find(r=>r.month==='2026-11');assert.equal(noGas.status,'missing');assert.deepEqual(noGas.missing,['gas']);
  assert.equal(B.seasonalBudget({...base({history:h}),fixedKnown:false}).rows.find(r=>r.month==='2026-11').status,'missing');
});
test('herkomst en voorrang: gemeten > opgegeven door de eigenaar > import uit statistieken; de herkomst is zichtbaar', () => {
  const r=B.seasonalBudget(base({history:hist({'2026-11':[100,120]}),userActuals:{'2026-11':{electricity:1,gas:1},'2026-10':{electricity:50,gas:10}},imported:{'2026-11':{electricityEur:9,gasEur:9},'2026-10':{electricityEur:9,gasEur:9},'2026-09':{electricityEur:60,gasEur:20}}}));
  const row=m=>r.rows.find(x=>x.month===m);assert.equal(row('2026-11').actualSource,'gemeten');assert.equal(row('2026-10').actualSource,'opgegeven');assert.equal(row('2026-10').actualEur,90);
  const imp=B.seasonalBudget(base({annualBudgetEur:2400,startMonth:9,imported:{'2026-09':{electricityEur:60,gasEur:20}}}));assert.equal(imp.rows[0].actualSource,'import');assert.equal(imp.rows[0].actualEur,110);
});
test('contractjaar: maanden vóór de contractstart tellen niet mee in profiel, afwijking of verwacht jaar', () => {
  const r=B.seasonalBudget(base({startMonth:9,contractStart:'2026-11',history:hist({'2026-09':[999,999],'2026-10':[999,999],'2026-11':[100,120]})}));
  assert.equal(r.rows[0].status,'other_contract');assert.equal(r.rows[1].status,'other_contract');assert.deepEqual(r.summary.otherContractMonths,['2026-09','2026-10']);assert.equal(r.summary.actualMonths,1);assert.equal(r.summary.ytdActualEur,250);assert.equal(r.profile.distinctMonths,1,'maanden van een ander contract zijn geen waarneming');
  assert.ok(r.warnings.some(w=>/ander contract/.test(w)));
});
test('status: nooit groen als essentiële gegevens ontbreken; grijs, indicatief, dan pas ok/let op/boven budget', () => {
  assert.equal(B.seasonalBudget(base()).summary.level,'unknown');                                                                  // geen volledige maand
  assert.equal(B.seasonalBudget({...base({history:hist({'2026-11':[100,120]})}),fixedKnown:false}).summary.level,'unknown');       // vaste kosten onbekend
  const gap=B.seasonalBudget(base({history:hist({'2026-11':[100,120]})}));assert.equal(gap.summary.level,'unknown','verstreken maanden ontbreken');assert.ok(gap.summary.levelReason.length>10);
  const ind=B.seasonalBudget(base({startMonth:11,contractStart:'2026-11',history:hist({'2026-11':[100,120]})}));assert.equal(ind.summary.level,'indicative');assert.equal(ind.summary.installment.verdict,'not_assessable');
  const rows={};for(let m=1;m<=12;m++){rows[`2025-${String(m).padStart(2,'0')}`]=[80,[1,2,3,11,12].includes(m)?150:15];}
  const cur={};for(let m=1;m<=11;m++)cur[`2026-${String(m).padStart(2,'0')}`]=[80,[1,2,3,11].includes(m)?150:15];
  const calm=B.seasonalBudget(base({history:hist({...rows,...cur})}));assert.equal(calm.summary.level,'ok');assert.equal(calm.summary.confidence,'medium');assert.ok(calm.summary.expectedYearRangeEur);
  const pricey=B.seasonalBudget(base({annualBudgetEur:1200,history:hist({...rows,...cur})}));assert.ok(['watch','over'].includes(pricey.summary.level));assert.equal(pricey.summary.installment.verdict,'too_low');
});
test('voorschotten zijn geen kosten: verrekeningsstand staat los van de afwijking; zonder voorschotgegevens geen stand', () => {
  const h=hist({'2026-10':[90,60],'2026-11':[100,120]}),r=B.seasonalBudget(base({startMonth:10,contractStart:'2026-10',history:h,advancesByMonth:{'2026-10':200,'2026-11':200}}));
  const o=r.rows.find(x=>x.month==='2026-10'),n=r.rows.find(x=>x.month==='2026-11');assert.equal(o.actualEur,180);assert.equal(o.settlementBalanceEur,20);assert.equal(n.settlementBalanceEur,-30);
  assert.notEqual(n.cumulativeDeviationEur,n.settlementBalanceEur);assert.equal(B.seasonalBudget(base({startMonth:10,history:h})).rows.find(x=>x.month==='2026-11').settlementBalanceEur,null);
});
test('lopende maand telt als schatting mee; boekjaar volgt de startmaand; ongeldige invoer geeft not_configured', () => {
  const r=B.seasonalBudget(base({current:{toDateEur:120,projectedEur:260}})),cur=r.rows.find(x=>x.status==='current');assert.equal(cur.projectedEur,260);assert.match(cur.projectedLabel,/schatting/);
  assert.deepEqual(B.budgetYearKeys(Date.parse('2026-12-20T10:00:00Z'),11).slice(0,2),['2026-11','2026-12']);assert.equal(B.budgetYearKeys(Date.parse('2027-02-10T10:00:00Z'),11)[0],'2026-11');
  for(const bad of [{annualBudgetEur:0},{annualBudgetEur:null},{annualBudgetEur:'abc'},{now:undefined}])assert.equal(B.seasonalBudget({...base(),...bad}).status,'not_configured');
});
test('allocateCents: grootste-restmethode geeft altijd exact de totaalsom', () => {
  for(const [t,w] of [[240000,[1,1,1]],[100,[3,3,3]],[1,[1,1,1,1]],[240000,B.PROVISIONAL_PROFILE]])assert.equal(B.allocateCents(t,w).reduce((a,b)=>a+b,0),t);
});
test('#128: het seizoensprofiel volgt de kalendermaand, ook als het budgetjaar niet in januari begint', () => {
  const byMonth=r=>Object.fromEntries(r.rows.map(x=>[Number(x.month.slice(5)),x.budgetEur]));
  const profile=[12,11,9,6,4,3,3,3,4,7,10,12],plain={userProfile:profile,fixedMonthlyEur:0};
  const january=byMonth(B.seasonalBudget(base({...plain,startMonth:1})));
  for(const startMonth of [4,11]){
    const got=byMonth(B.seasonalBudget(base({...plain,startMonth})));
    for(let m=1;m<=12;m++)assert.ok(Math.abs(got[m]-january[m])<=0.011,`start ${startMonth}, maand ${m}: ${got[m]} in plaats van ${january[m]}`);
  }
});
