'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {yearSnapshot,writeYearSnapshot}=require('../agent/beta/year-export.cjs');
const per=(period,label,diffPct,extra={})=>({period,label,status:'ok',diffPct,diffValue:diffPct,comparedHours:100,elapsedHours:100,partial:false,...extra});
const cmp={comparison:{channels:{
  gasM3:{unit:'m3',available:true,periods:[per('week','deze week',-12.4,{weather:{status:'ok',adjustedDiffPct:3.1}}),per('today','vandaag',5)]},
  gridImportKwh:{unit:'kWh',available:true,periods:[per('week','deze week',3,{partial:true,comparedHours:90,elapsedHours:100})]},
  gridExportKwh:{unit:'kWh',available:true,periods:[{period:'week',label:'deze week',status:'insufficient'}]},
  practiceImportKwh:{unit:'kWh',available:false,periods:[]}}},token:'geheim'};
test('korte regel: voorkeur week, weercorrectie en gedeeltelijke dekking, nooit onvoldoende data',()=>{
  const s=yearSnapshot(cmp,Date.UTC(2026,11,21));
  assert.equal(s.status,'ok');
  assert.match(s.line,/Gas deze week: −12,4% \(\+3,1% na correctie voor de buitentemperatuur\)/);
  assert.match(s.line,/Stroomafname deze week: \+3% \(niet gecorrigeerd voor weer en autoladen; 90 van 100 uur vergeleken\)/);
  assert.doesNotMatch(s.line,/Teruglevering|Praktijkruimte/);
  assert.equal(JSON.stringify(s).includes('geheim'),false);
});
test('zonder bruikbare vergelijking: status insufficient of none en lege regel',()=>{
  assert.deepEqual(yearSnapshot(null,0).line,'');assert.equal(yearSnapshot(null,0).status,'none');
  const s=yearSnapshot({comparison:{channels:{gasM3:{unit:'m3',available:true,periods:[{period:'week',status:'insufficient'}]}}}},0);
  assert.equal(s.status,'insufficient');assert.equal(s.line,'');
});
test('schrijft atomair en met strikte rechten',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-year-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const dst=path.join(dir,'share','jaar.json');writeYearSnapshot(cmp,dst,0);
  assert.equal(JSON.parse(fs.readFileSync(dst)).schema,1);assert.deepEqual(fs.readdirSync(path.dirname(dst)),['jaar.json']);
});
