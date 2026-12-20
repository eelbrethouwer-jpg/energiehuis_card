'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {readUsageStatistics,channelMonths,DEFAULT_SOURCES}=require('../agent/beta/usage-statistics.cjs');
const {validateUsage,SCHEMA}=require('../agent/beta/historical-usage.cjs');
const {BetaPredictive}=require('../agent/beta/beta-predictive.cjs');
const HOUR=3600e3;
// Fake alleen-lezen socket: uurstatistieken per id als {start(ms),sum}; telt de berichttypen die zijn gestuurd.
const socket=(stats,units={})=>({sent:[],async request(type,p){this.sent.push(type);
  if(type==='recorder/list_statistic_ids')return Object.keys(stats).map(id=>({statistic_id:id,source:'energiehuis',statistics_unit_of_measurement:units[id]||(id.includes('gas')?'m³':'kWh'),has_sum:true}));
  if(type==='recorder/statistics_during_period'){const id=p.statistic_ids[0];return {[id]:stats[id]||[]};}
  throw Error('niet toegestaan in test: '+type);}});
// Uurrijen vanaf `from` (UTC ms), `n` uren, lineaire teller met `perHour` per uur; `skip` = Set van uurindexen zonder rij.
const rows=(from,n,perHour,skip=new Set(),base=0)=>{const out=[];let s=base;for(let i=0;i<n;i++){s+=i===0?0:perHour;if(!skip.has(i))out.push({start:from+i*HOUR,sum:Math.round(s*1e4)/1e4});}return out;};
// Zaaduur 31 mei 23:00 lokaal + 720 uren juni: juni is volledig bekend (30 dagen), juli ontbreekt.
const ALL=(o={})=>({'energiehuis:p1_import_t1':rows(Date.UTC(2026,4,31,21),721,0.5),'energiehuis:p1_import_t2':rows(Date.UTC(2026,4,31,21),721,0.25),
  'energiehuis:p1_export_t1':rows(Date.UTC(2026,4,31,21),721,0.1),'energiehuis:p1_export_t2':rows(Date.UTC(2026,4,31,21),721,0),
  'energiehuis:gas':rows(Date.UTC(2026,4,31,21),721,0.2),'energiehuis:practice_import':rows(Date.UTC(2026,4,31,21),721,0.05),...o});
test('maanden: volledige maand somt T1+T2, dagen en uren kloppen; eerste (zaad)uur telt niet',async()=>{
  const s=socket(ALL()),r=await readUsageStatistics({socket:s,now:Date.UTC(2026,6,2)});
  assert.deepEqual(r.errors,[]);const m=r.usage.months['2026-06'];
  assert.equal(m.knownDays,30);assert.equal(m.daysInMonth,30);
  assert.equal(m.gridImportKwh,540);assert.equal(m.gridExportKwh,72);assert.equal(m.gasM3,144);assert.equal(m.practiceImportKwh,36);   // 30 dagen × 24 uur × (0,75 / 0,1 / 0,2 / 0,05)
  assert.ok(!('practiceExportKwh' in m),'praktijkruimte export bestaat niet en wordt niet verzonnen');
  assert.ok(s.sent.every(t=>['recorder/list_statistic_ids','recorder/statistics_during_period'].includes(t)),'alleen leesopdrachten');
});
test('gat in één kanaal: onbekende dagen tellen niet mee, knownDays is het minimum, geen nul en geen schatting',async()=>{
  const skip=new Set();for(let i=24*9;i<24*9+30;i++)skip.add(i);               // 30 uur zonder rij in praktijkruimte (raakt 3 dagen)
  const r=await readUsageStatistics({socket:socket(ALL({'energiehuis:practice_import':rows(Date.UTC(2026,4,31,21),721,0.05,skip)})),now:Date.UTC(2026,6,2)});
  const m=r.usage.months['2026-06'];assert.ok(m.knownDays<30,`knownDays ${m.knownDays}`);assert.equal(m.gridImportKwh,540);       // het net heeft geen gat; het volledige maandtotaal blijft
  assert.ok(m.practiceImportKwh<36&&m.practiceImportKwh>0);
});
test('kanaal zonder bekende dag in een maand ontbreekt (null/afwezig), nooit 0; ontbrekende statistiek wordt gemeld',async()=>{
  const st=ALL();delete st['energiehuis:practice_import'];
  const r=await readUsageStatistics({socket:socket(st),now:Date.UTC(2026,6,2)});
  assert.ok(!('practiceImportKwh' in r.usage.months['2026-06']));
  const inv=r.inventory.find(i=>i.channel==='practiceImportKwh');assert.equal(inv.available,false);assert.match(inv.reason,/geen statistiek: energiehuis:practice_import/);
});
test('eenheid die niet past sluit het kanaal uit; zonder enige statistiek is usage null met melding',async()=>{
  const r=await readUsageStatistics({socket:socket(ALL(),{'energiehuis:gas':'kWh'}),now:Date.UTC(2026,6,2)});
  assert.ok(!('gasM3' in r.usage.months['2026-06']));assert.match(r.inventory.find(i=>i.channel==='gasM3').reason,/eenheid wijkt af/);
  const e=await readUsageStatistics({socket:socket({}),now:Date.UTC(2026,6,2)});assert.equal(e.usage,null);assert.ok(e.errors.length);
});
test('dalende teller (reset) wordt niet als verbruik gebruikt; resultaat blijft geldig volgens validateUsage',async()=>{
  const g=rows(Date.UTC(2026,4,31,21),721,0.2);for(let i=100;i<g.length;i++)g[i].sum-=50;   // sprong omlaag
  const r=await readUsageStatistics({socket:socket(ALL({'energiehuis:gas':g})),now:Date.UTC(2026,6,2)});
  assert.ok(r.usage.months['2026-06'].knownDays<30);assert.ok(r.usage.months['2026-06'].gasM3>=0);assert.equal(r.usage.schema,SCHEMA);                     // al gevalideerd door readUsageStatistics
});
test('zomer-/wintertijd: een dag van 25 uur is bekend als alle 25 uren er zijn',()=>{
  const from=Date.UTC(2026,9,24,21),m=channelMonths([rows(from,24*4,1).map(r=>({t:r.start,sum:r.sum}))]);   // 25 okt 2026 heeft 25 uur
  assert.equal(m['2026-10'].knownDays,3);assert.equal(m['2026-10'].value,25+24+24);   // 25 okt (25 uur), 26 en 27 okt; 28 okt is maar deels aanwezig
});
test('Beheer: live statistieken gaan voor op de optie; de optie is terugval; zonder beide geen paneel',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'us-')),opt=validateUsage({schema:SCHEMA,months:{'2026-01':{gridImportKwh:1,knownDays:31,daysInMonth:31}}});
  const mk=config=>new BetaPredictive({dir:fs.mkdtempSync(path.join(os.tmpdir(),'us-')),config:{entities:{},...config},history:{data:{hours:{},months:{}},setQuarter(){},save(){}}});
  const noneB=mk({});assert.equal(noneB.management().historicalUsage,null);
  const optB=mk({historicalUsage:opt});assert.equal(optB.management().historicalUsage.origin,'optie');
  const b=mk({historicalUsage:opt});await b.runImport(socket(ALL()));
  const hu=b.management().historicalUsage;assert.equal(hu.origin,'statistieken');assert.equal(hu.last,'2026-06');assert.ok(hu.statistics.inventory.every(i=>i.available));
  const c=mk({historicalUsage:opt});await c.runImport(socket({}));                   // geen statistieken: terugval op de optie
  assert.equal(c.management().historicalUsage.origin,'optie');
  const d=mk({});await d.runImport(socket({}));assert.equal(d.management().historicalUsage,null);
});
test('een fout in het lezen van de statistieken blokkeert de import niet',async()=>{
  const b=new BetaPredictive({dir:fs.mkdtempSync(path.join(os.tmpdir(),'us-')),config:{entities:{}},history:{data:{hours:{},months:{}},setQuarter(){},save(){}}});
  const s={async request(t){if(t==='recorder/list_statistic_ids')throw Error('ws kapot');return {};}};
  const res=await b.runImport(s);assert.ok(res);assert.ok(b.state.usageStats.errors.length||b.state.usageStats.usage===null);
});
test('bronnen: standaard zijn de statistieken van de historische import; praktijkruimte staat los van het net',()=>{
  assert.deepEqual(DEFAULT_SOURCES.gridImportKwh.ids,['energiehuis:p1_import_t1','energiehuis:p1_import_t2']);
  assert.deepEqual(DEFAULT_SOURCES.practiceImportKwh.ids,['energiehuis:practice_import']);assert.ok(!DEFAULT_SOURCES.gridImportKwh.ids.some(i=>i.includes('practice')));
});
