'use strict';
// Seizoensverdeling uit eigen verbruik (kWh/m³): alleen een verdeling, nooit bedragen; onvolledige historie valt terug op het voorlopige profiel.
const test=require('node:test');
const assert=require('node:assert/strict');
const B=require('../agent/predictive/seasonal-budget.cjs');
const U=require('../agent/beta/historical-usage.cjs');
const NOW=Date.parse('2026-12-20T10:00:00Z');
const dim=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
// Winter: veel gas; zomer: weinig gas en teruglevering.
const GAS=[150,130,100,60,30,15,10,10,25,60,110,150],IMP=[1100,950,900,800,700,650,650,650,700,800,950,1100],EXP=[10,20,60,110,150,180,180,150,100,50,20,10];
function usage(over={}){const months={};for(let i=0;i<12;i++){const y=i===11?2025:2026,key=`${y}-${String(i+1).padStart(2,'0')}`,d=dim(y,i+1);months[key]={gridImportKwh:IMP[i],gridExportKwh:EXP[i],gasM3:GAS[i],knownDays:d,daysInMonth:d,...(over[key]||{})};}return {schema:'historical-usage/1',months};}
const base=(o={})=>({now:NOW,annualBudgetEur:2400,gasConfigured:true,fixedKnown:true,fixedMonthlyEur:0,fixedIncluded:false,...o});

test('usageProfile: 12 verhoudingen die samen 1 zijn, winter zwaarder dan zomer, geen bedragen', () => {
  const p=U.usageProfile(usage());assert.equal(p.shares.length,12);
  assert.ok(Math.abs(p.shares.reduce((a,b)=>a+b,0)-1)<0.001);assert.ok(p.shares[0]>p.shares[6]*2);
  assert.ok(!JSON.stringify(Object.keys(p)).match(/eur/i)||Object.keys(p).every(k=>['shares','basis','prices'].includes(k)));
});
test('usageProfile: onbekend of onvolledig geeft null (nooit opvullen)', () => {
  assert.equal(U.usageProfile(null),null);
  assert.equal(U.usageProfile(usage({'2026-03':{gasM3:null}})),null,'gas onbekend in één maand');
  assert.equal(U.usageProfile(usage({'2026-03':{knownDays:20}})),null,'minder dan 80% van de dagen bekend');
  const u=usage();delete u.months['2026-07'];assert.equal(U.usageProfile(u),null,'maand ontbreekt');
});
test('usageProfile: negatieve netto stroom telt als 0 met een ondergrens; eigen prijzen worden gebruikt', () => {
  const p=U.usageProfile(usage({'2026-06':{gridImportKwh:100,gridExportKwh:900,gasM3:0}}));assert.ok(p.shares[5]>0);
  const a=U.usageProfile(usage(),{gasEurPerM3:5}),b=U.usageProfile(usage(),{gasEurPerM3:0.1});assert.ok(a.shares[0]/a.shares[6]>b.shares[0]/b.shares[6]);
});
test('seizoensbudget gebruikt het historieprofiel als startverdeling en blijft exact het jaarbudget', () => {
  const sh=U.usageProfile(usage()).shares,r=B.seasonalBudget(base({historyProfile:sh}));
  assert.equal(r.profile.source,'usage_history');assert.equal(r.profile.stage,'history');assert.match(r.profile.label,/12 maanden eigen verbruik/);
  assert.equal(Math.round(r.rows.reduce((s,x)=>s+x.budgetEur*100,0))/100,2400);
  assert.ok(r.rows[0].budgetEur>r.rows[6].budgetEur,'januari duurder dan juli');
  assert.ok(r.warnings.some(w=>/aangenomen prijzen/.test(w)));assert.equal(r.rows[0].budgetLabel,'uit eigen verbruik');
  const prov=B.seasonalBudget(base());assert.notDeepEqual(r.rows.map(x=>x.budgetEur),prov.rows.map(x=>x.budgetEur));
});
test('een door de eigenaar opgegeven profiel gaat voor op het historieprofiel; ongeldig historieprofiel valt terug op voorlopig', () => {
  const sh=U.usageProfile(usage()).shares;
  assert.equal(B.seasonalBudget(base({userProfile:[3,3,2,2,1,1,1,1,1,2,3,3],historyProfile:sh})).profile.source,'user');
  const bad=B.seasonalBudget(base({historyProfile:[1,2,3]}));assert.equal(bad.profile.stage,'provisional');assert.equal(bad.profile.source,'provisional');
});
test('historieprofiel geeft nog geen groene status zonder werkelijke kosten', () => {
  const r=B.seasonalBudget(base({historyProfile:U.usageProfile(usage()).shares}));assert.notEqual(r.summary.level,'ok');
});
test('een maand met enkele ontbrekende dagen telt mee, omgerekend naar een gemiddelde per bekende dag', () => {
  const full=U.usageProfile(usage()),part=U.usageProfile(usage({'2026-03':{knownDays:28,gridImportKwh:IMP[2]*28/31,gridExportKwh:EXP[2]*28/31,gasM3:GAS[2]*28/31}}));
  assert.ok(part);assert.ok(Math.abs(part.shares[2]-full.shares[2])<0.001,'zelfde aandeel na omrekening');
});
