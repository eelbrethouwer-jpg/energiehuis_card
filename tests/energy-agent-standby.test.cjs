'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {History,HOUR,QUARTER}=require('../agent/energy/history.cjs');
const {standbyReport}=require('../agent/energy/patterns.cjs');
const {zonedToUtc}=require('../agent/energy/time.cjs');
const {adviceFrom}=require('../agent/intelligence.cjs');
const {adviceList}=require('../agent/beta/advice-list.cjs');

// Nagebootste nachten rond december 2026. `back` = aantal nachten voor vandaag (0 = afgelopen nacht).
const morning=(back=0)=>zonedToUtc(2026,12,29-back,7,0);
function build(values,{nights=45}={}){
  const history=new History(null);
  for(let back=nights-1;back>=0;back--){
    const from=zonedToUtc(2026,12,29-back,0,0);
    for(let i=0;i<24;i++){
      // Koelkast die aan en uit gaat plus wat ruis: het minimum is het sluipverbruik.
      const base={house:200+(back*7%5)*3+(i%3)*40,charger:0,...values(back,i)};
      for(const [channel,value] of Object.entries(base))if(value!==null)history.setQuarter(channel,from+i*QUARTER,value);
    }
  }
  return history;
}
const step=days=>back=>back<days?{house:250+(back*7%5)*3}:{};

test('een stijging van 50 watt wordt binnen een week gemeld en niet meteen',()=>{
  const history=build(step(7));
  assert.equal(standbyReport(history,morning(6)).status,'normal','na één nacht nog niet blijvend');
  const report=standbyReport(history,morning(0));
  assert.equal(report.status,'rising');
  assert.ok(Math.abs(report.currentW-report.referenceW-50)<10);
  assert.ok(report.weeks.length>=6&&report.weeks.at(-1).watts>report.weeks.at(-2).watts);
  const items=adviceFrom({at:new Date(morning()).toISOString(),costs:{electricityMonth:null},patterns:{standby:report}},{});
  assert.equal(items.length,1);assert.equal(items[0].kind,'standby');assert.match(items[0].reason,/kWh per jaar/);
  assert.equal(adviceList({decisions:items,now:morning()})[0].channel,'standby');
});

test('gelijk verbruik of één hoge nacht geeft geen melding',()=>{
  assert.equal(standbyReport(build(()=>({})),morning()).status,'normal');
  assert.equal(standbyReport(build(back=>back===1?{house:900}:{}),morning()).status,'normal');
});

test('een nacht waarin de auto laadt telt niet mee',()=>{
  // Elke nacht van de laatste week 's nachts even laden, met een hoger huisverbruik als restfout.
  const history=build((back,i)=>back<3?{house:600,charger:i===10?7000:0}:{});
  const report=standbyReport(history,morning());
  assert.equal(report.status,'normal');assert.equal(report.recentNights,4);
  assert.equal(standbyReport(build(back=>back<7?{house:600,charger:7000}:{}),morning()).status,'insufficient');
});

test('onbekende laadpaal of ontbrekende metingen zijn geen nul',()=>{
  const report=standbyReport(build(back=>back<7?{house:600,charger:null}:{}),morning());
  assert.equal(report.status,'insufficient');assert.equal(report.currentW,null);
  assert.equal(standbyReport(build(()=>({}),{nights:12}),morning()).status,'learning');
  assert.equal(standbyReport(new History(null),morning()).status,'learning');
});

test('een stijging in de praktijkruimte is geen sluipverbruik van het huis',()=>{
  // Huissensor telt de praktijk mee (overdag aantoonbaar).
  const history=build(back=>({practice:back<7?150:50,house:back<7?350:250,net:back<7?350:250,solar:0}));
  for(let back=10;back>0;back--)for(let h=9;h<11;h++){const t=zonedToUtc(2026,12,29-back,h,0);for(const [c,v] of Object.entries({practice:1500,house:1900,net:1900,solar:0,charger:0}))history.setQuarter(c,t,v);}
  const report=standbyReport(history,morning());
  assert.equal(report.practice,'excluded');assert.equal(report.status,'normal');
});

test('onbekend of de praktijk in de huissensor zit: geen melding door een dalende praktijk',()=>{
  const report=standbyReport(build(back=>({practice:back<7?20:120})),morning());
  assert.equal(report.practice,'unknown');assert.equal(report.status,'normal');
});
