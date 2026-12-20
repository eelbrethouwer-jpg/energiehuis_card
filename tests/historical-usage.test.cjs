'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {validateUsage,summarize,SCHEMA}=require('../agent/beta/historical-usage.cjs');
const {BetaPredictive}=require('../agent/beta/beta-predictive.cjs');
const good=()=>({schema:SCHEMA,source:'historical-energy-dataset/1',timezone:'Europe/Amsterdam',months:{
  '2026-01':{gridImportKwh:100.5,gridExportKwh:10,practiceImportKwh:20,gasM3:50,knownDays:31,daysInMonth:31},
  '2026-02':{gridImportKwh:80.25,gridExportKwh:5,practiceImportKwh:null,gasM3:40,knownDays:28,daysInMonth:28},
  '2026-04':{gridImportKwh:60,gridExportKwh:3,practiceImportKwh:15,gasM3:null,knownDays:28,daysInMonth:30}}});
const bad=(mut,re)=>{const o=good();mut(o);assert.throws(()=>validateUsage(o),re);};
test('historisch verbruik: geldige invoer wordt genormaliseerd en null blijft null',()=>{
  const u=validateUsage(good());assert.equal(u.months['2026-02'].practiceImportKwh,null);assert.equal(u.months['2026-04'].gasM3,null);assert.equal(u.timezone,'Europe/Amsterdam');
});
test('historisch verbruik: elke fout geeft een duidelijke melding met de sleutel',()=>{
  assert.throws(()=>validateUsage(null),/JSON-object/);assert.throws(()=>validateUsage([]),/JSON-object/);
  bad(o=>{o.schema='x';},/schema moet historical-usage\/1/);
  bad(o=>{o.extra=1;},/onbekende sleutel: extra/);
  bad(o=>{o.timezone='UTC';},/timezone/);
  bad(o=>{o.datasetSha256='abc';},/datasetSha256/);
  bad(o=>{o.months={};},/leeg/);
  bad(o=>{o.months['2026-13']=o.months['2026-01'];},/JJJJ-MM/);
  bad(o=>{o.months['2026-01'].gridImportKwh=-1;},/2026-01\.gridImportKwh/);
  bad(o=>{o.months['2026-01'].gridImportKwh='5';},/getal/);
  bad(o=>{o.months['2026-01'].gridImportKwh=NaN;},/getal/);
  bad(o=>{o.months['2026-01'].waterM3=1;},/onbekende sleutel waterM3/);
  bad(o=>{delete o.months['2026-01'].knownDays;},/verplicht/);
  bad(o=>{o.months['2026-02'].daysInMonth=29;},/kalender/);
  bad(o=>{o.months['2026-04'].knownDays=31;},/groter/);
  bad(o=>{o.months['2026-01']={knownDays:31,daysInMonth:31};},/geen enkel kanaal/);
  bad(o=>{o.months['2026-01'].costEur=5;},/geldbedragen/);
  bad(o=>{o.totalEur=5;},/geldbedragen/);
  bad(o=>{o.months={};for(let i=0;i<25;i++){const y=2024+Math.floor(i/12),m=String(i%12+1).padStart(2,'0');o.months[`${y}-${m}`]={gasM3:1,knownDays:1,daysInMonth:new Date(Date.UTC(y,i%12+1,0)).getUTCDate()};}},/maximaal 24/);
});
test('historisch verbruik: schrikkeljaar en kalender',()=>{
  const o=good();o.months={'2028-02':{gasM3:1,knownDays:29,daysInMonth:29}};assert.ok(validateUsage(o));
});
test('historisch verbruik: samenvatting telt alleen bekende waarden en houdt praktijkruimte apart',()=>{
  const s=summarize(validateUsage(good()));
  assert.equal(s.totals.gridImportKwh.value,240.75);assert.equal(s.totals.practiceImportKwh.value,35);assert.equal(s.totals.practiceImportKwh.months,2);
  assert.equal(s.totals.gasM3.value,90);assert.equal(s.totals.gasM3.months,2);
  assert.ok(!('gridTotalKwh' in s.totals));                          // praktijkruimte nooit bij het net
  assert.deepEqual(s.rows.map(r=>r.complete),[true,true,false]);assert.equal(s.first,'2026-01');assert.equal(s.last,'2026-04');
  assert.ok(!JSON.stringify(s).toLowerCase().includes('eur'));
  assert.equal(summarize(null),null);
});
test('historisch verbruik: floatsommen zijn exact tot 3 decimalen',()=>{
  const o=good();o.months={'2026-01':{gridImportKwh:0.1,knownDays:31,daysInMonth:31},'2026-03':{gridImportKwh:0.2,knownDays:31,daysInMonth:31}};
  assert.equal(summarize(validateUsage(o)).totals.gridImportKwh.value,0.3);
});
function beta(config){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hu-'));return new BetaPredictive({dir,config:{entities:{},...config},history:{data:{hours:{},months:{}}}});}
test('Beheer: zonder optie is historicalUsage null en de rest ongewijzigd',()=>{
  const m=beta({}).management();assert.equal(m.historicalUsage,null);assert.ok(m.history&&m.version&&m.findings);
});
test('Beheer: met optie staat de samenvatting in management(); History blijft onaangeroerd',()=>{
  const b=beta({historicalUsage:validateUsage(good())}),m=b.management();
  assert.equal(m.historicalUsage.monthCount,3);assert.equal(m.history.hours,0);assert.equal(m.history.monthsMeasured,0);
  assert.deepEqual(Object.keys(b.history.data).sort(),['hours','months']);
});
test('start.cjs en config.yaml kennen de optie; leeg is de standaard',()=>{
  const root=path.join(__dirname,'..','energy_agent_beta_app');
  const yml=fs.readFileSync(path.join(root,'config.yaml'),'utf8'),start=fs.readFileSync(path.join(root,'start.cjs'),'utf8');
  assert.match(yml,/^  historical_usage_json: ''$/m);assert.match(yml,/^  historical_usage_json: str\?$/m);
  assert.match(start,/validateUsage\(raw\)/);assert.match(start,/historical_usage_json: geen geldige JSON/);
});
