'use strict';
const test=require('node:test');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');
const {History,HOUR,QUARTER}=require('../agent/energy/history.cjs');
const {backfill}=require('../agent/energy/backfill.cjs');
const {standbyReport,analyzePatterns}=require('../agent/energy/patterns.cjs');
const {zonedToUtc}=require('../agent/energy/time.cjs');
const {adviceFrom}=require('../agent/intelligence.cjs');
const {adviceList}=require('../agent/beta/advice-list.cjs');
const {EnergyAgent,JsonStore,finite}=require('../agent/lib.cjs');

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

test('een vast weekpatroon houdt de melding van een stijging niet tegen',()=>{
  // Vijf nachten 200 W en twee 260 W per week; daarna alles 50 W hoger.
  const weekly=rise=>back=>({house:(back%7<2?260:200)+(back<7?rise:0)});
  assert.equal(standbyReport(build(weekly(0)),morning()).status,'normal');
  assert.equal(standbyReport(build(weekly(50)),morning()).status,'rising');
});

test('een nacht met een deels onbekende laadpaal telt niet mee',()=>{
  // Vier kwartieren zonder laadpaalmeting (een sessie kan daarin vallen), de rest 0 W.
  const report=standbyReport(build((back,i)=>back<7?{house:600,charger:i>=8&&i<12?null:0}:{}),morning());
  assert.equal(report.status,'insufficient');assert.equal(report.recentNights,0);
});

test('zonder huissensor wordt de praktijkruimte niet nog eens van de berekende huiswaarde afgetrokken',async()=>{
  // Berekende huiswaarde (praktijk al eraf) en praktijk (altijd onder 200 W) stijgen allebei 50 W.
  const history=build(back=>({house:back<7?250:200,practice:back<7?150:100}));
  assert.equal(standbyReport(history,morning()).practice,'unknown','zonder herkomst is de samenstelling niet bekend');
  const report=standbyReport(history,morning(),{houseDerived:true});
  assert.equal(report.status,'rising');assert.equal(report.practice,'excluded');assert.equal(report.currentW,250);
});

test('de analyse geeft door dat de huiswaarde berekend is',()=>{
  const history=build(back=>({house:back<7?250:200,practice:back<7?150:100}));
  assert.equal(analyzePatterns(history,{},morning(),{houseDerived:true}).standby.status,'rising');
  const result={at:new Date(morning()).toISOString(),readings:{},powerW:{}},agent={history,config:{entities:{},historyRetentionDays:90},logger:{error(){}},store:{data:{memory:{}}}};
  EnergyAgent.prototype.enrich.call(agent,result,{});
  assert.equal(result.patterns.standby.status,'rising');
});

test('een nieuwe sluipverbruikmelding vervangt die van de vorige week',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-standby-'));
  try{
    const store=new JsonStore(path.join(dir,'state.json'));store.load();
    const standby={status:'rising',currentW:250,referenceW:200,practice:'not_subtracted'};
    const advise=at=>adviceFrom({at:new Date(at).toISOString(),costs:{electricityMonth:null},patterns:{standby}},{});
    const week=7*86400000,boundary=Math.ceil(morning()/week)*week;
    for(const at of [boundary-3600000,boundary-1800000,boundary+3600000])for(const item of advise(at))store.addDecisionOnce(item);
    const shown=adviceList({decisions:store.data.decisions,now:boundary+7200000});
    assert.equal(store.data.decisions.length,2);assert.equal(shown.length,1);assert.equal(shown[0].id,store.data.decisions[1].id);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('laden dat binnen hetzelfde kwartier stopt sluit de nacht toch uit',()=>{
  const history=build(back=>back<7?{house:600}:{});
  for(let back=0;back<7;back++){
    const at=zonedToUtc(2026,12,29-back,2,0)+5*60000;
    history.record({at:new Date(at).toISOString(),powerW:{charger:7000},readings:{}});
    history.record({at:new Date(at+7*60000).toISOString(),powerW:{charger:0},readings:{}});
  }
  const report=standbyReport(history,morning());
  assert.equal(report.status,'insufficient');assert.equal(report.recentNights,0);
});

test('een korte laadsessie uit de recorderhistorie sluit de nacht ook uit',async()=>{
  const now=morning(),night=zonedToUtc(2026,12,29,2,0),history=new History(null);
  const row=(at,state)=>({entity_id:'sensor.laadpaal',last_changed:new Date(at).toISOString(),state});
  await backfill({reader:{history:async(ids,start,end)=>night>=start&&night<end?[[row(night+60000,'7000'),row(night+120000,'0')]]:[]},history,config:{entities:{charger:'sensor.laadpaal'}},states:{'sensor.laadpaal':{attributes:{unit_of_measurement:'W'}}},finite,now,days:2});
  assert.equal(history.chargerPeak(night,night+HOUR),7000);
});

test('een ingestelde laadpaal die nooit een meting levert maakt de nachten onbekend',()=>{
  const history=build(back=>({house:back<7?600:200,charger:null}));
  assert.equal(standbyReport(history,morning()).status,'rising','zonder ingestelde laadpaal tellen de nachten mee');
  const result={at:new Date(morning()).toISOString(),readings:{charger:{value:null,quality:'unavailable'}},powerW:{charger:null}};
  const agent={history,config:{entities:{charger:'sensor.laadpaal'},historyRetentionDays:90},logger:{error(){}},store:{data:{memory:{},decisions:[],outcomes:[],approvals:[]}}};
  EnergyAgent.prototype.enrich.call(agent,result,{});
  assert.equal(result.patterns.standby.status,'learning');assert.equal(result.patterns.standby.recentNights,0);
});

test('onbekende samenstelling: een stijging van huis en praktijk samen wordt gekwalificeerd gemeld',()=>{
  const report=standbyReport(build(back=>({house:back<7?250:200,practice:back<7?150:100})),morning());
  assert.equal(report.practice,'unknown');assert.equal(report.status,'rising');assert.equal(report.currentW,250);assert.equal(report.referenceW,200);
  const [item]=adviceFrom({at:new Date(morning()).toISOString(),costs:{electricityMonth:null},patterns:{standby:report}},{});
  assert.equal(item.title,'Gemeten nachtverbruik is gestegen');assert.match(item.reason,/praktijkruimte daarin meetelt/);
});

test('laden over middernacht sluit de nacht uit, ook als er na middernacht geen laadpiek is gemeten',async()=>{
  // Laden van 23.50 tot 00.05 uur; het eerste kwartierpunt na middernacht (00.07.30) ziet alweer 0 W.
  const now=morning(),midnight=zonedToUtc(2026,12,29,0,0),row=(at,state)=>({entity_id:'sensor.laadpaal',last_changed:new Date(at).toISOString(),state});
  for(const days of [2,1+425/1440]){ // het tweede venster begint midden in de laadsessie, om 23.55 uur
    const history=new History(null),rows=[row(midnight-3*HOUR,'0'),row(midnight-10*60000,'7000'),row(midnight+5*60000,'0')];
    // Zoals Home Assistant: elk venster begint met de toestand op het startmoment.
    const reader={history:async(ids,start,end)=>{const before=rows.filter(r=>Date.parse(r.last_changed)<=start).at(-1);return [[...(before?[row(start,before.state)]:[]),...rows.filter(r=>Date.parse(r.last_changed)>start&&Date.parse(r.last_changed)<end)]];}};
    await backfill({reader,history,config:{entities:{charger:'sensor.laadpaal'}},states:{'sensor.laadpaal':{attributes:{unit_of_measurement:'W'}}},finite,now,days});
    assert.equal(history.chargerPeak(midnight,midnight+6*HOUR),7000);assert.equal(history.chargerPeak(midnight+QUARTER,midnight+6*HOUR),0,'na 00.15 uur is er niet geladen');
  }
});

test('laden dat precies om middernacht stopt telt niet voor de nacht erna',async()=>{
  const now=morning(),midnight=zonedToUtc(2026,12,29,0,0),history=new History(null),row=(at,state)=>({entity_id:'sensor.laadpaal',last_changed:new Date(at).toISOString(),state});
  await backfill({reader:{history:async(ids,start,end)=>midnight>start&&midnight<end?[[row(midnight-HOUR,'7000'),row(midnight,'0')]]:[]},history,config:{entities:{charger:'sensor.laadpaal'}},states:{'sensor.laadpaal':{attributes:{unit_of_measurement:'W'}}},finite,now,days:1});
  assert.equal(history.chargerPeak(midnight-HOUR,midnight),7000);assert.equal(history.chargerPeak(midnight,midnight+6*HOUR),0);
});

test('live: laden dat tussen twee metingen rond middernacht stopt sluit de nacht uit',()=>{
  const midnight=zonedToUtc(2026,12,29,0,0),live=(history,at,charger)=>history.record({at:new Date(at).toISOString(),powerW:{charger},readings:{}});
  const history=new History(null);live(history,midnight-5*60000,7000);live(history,midnight+10*60000,0);
  assert.equal(history.chargerPeak(midnight,midnight+6*HOUR),7000);
  // Na een lange onderbreking wordt niets aangenomen: de ontbrekende kwartieren sluiten de nacht al uit.
  const gap=new History(null);live(gap,midnight-5*60000,7000);live(gap,midnight+3*HOUR,0);
  assert.equal(gap.chargerPeak(midnight,midnight+6*HOUR),0);
});

test('vier laadnachten per week: drie bruikbare nachten zijn genoeg, als ze alle drie hoger liggen',()=>{
  const weekly=watts=>back=>back%7<4?{charger:7000,house:900}:{house:back<7?watts(back):200};
  const report=standbyReport(build(weekly(()=>250)),morning());
  assert.equal(report.recentNights,3);assert.equal(report.referenceNights,12);assert.equal(report.status,'rising');
  assert.equal(standbyReport(build(weekly(()=>200)),morning()).status,'normal');
  assert.equal(standbyReport(build(weekly(back=>back%7===4?200:250)),morning()).status,'normal','twee van de drie is niet consistent');
  assert.equal(standbyReport(build(back=>back%7<5?{charger:7000}:{house:back<7?250:200}),morning()).status,'learning','bij vijf laadnachten is er te weinig om te beoordelen');
});

// 29 december 2026 is een dinsdag: back 0 = dinsdag, 1 = maandag, 2 = zondag, 3 = zaterdag, 4 = vrijdag, 5 = donderdag, 6 = woensdag.
const weekendNight=back=>[2,3].includes(back%7);
test('vast weekpatroon met vier laadnachten: vergeleken wordt met dezelfde weekdagen',()=>{
  // Doordeweeks 200 W, weekend 300 W; in de laatste week alles 50 W hoger en laden van donderdag tot en met zondag.
  const charging=back=>back>=2&&back<=5;
  const run=rise=>standbyReport(build(back=>charging(back)?{charger:7000,house:900}:{house:(weekendNight(back)?300:200)+(back<7?rise:0)}),morning());
  const up=run(50);assert.equal(up.recentNights,3);assert.equal(up.status,'rising');assert.equal(up.currentW,250);assert.equal(up.referenceW,200);
  assert.equal(run(0).status,'normal');
});

test('alleen de duurdere weekendnachten over: het vaste weekpatroon is geen stijging',()=>{
  const run=rise=>standbyReport(build(back=>back<7&&[0,1,6].includes(back)?{charger:7000}:{house:(back%7>=2&&back%7<=5?300:200)+(back<7?rise:0)}),morning());
  assert.equal(run(0).status,'normal');assert.equal(run(0).referenceW,300);assert.equal(run(50).status,'rising');
});

test('nachten zonder vergelijkbare weekdagen worden niet beoordeeld',()=>{
  // In de referentie laadde de auto elk weekend; nu zijn er maar twee doordeweekse nachten te vergelijken.
  const report=standbyReport(build(back=>back>=7?(weekendNight(back)?{charger:7000}:{house:200}):[0,1,2,3].includes(back)?{house:400}:{charger:7000}),morning());
  assert.equal(report.recentNights,4);assert.equal(report.status,'insufficient');
});

test('recorderimport die midden in een nachtelijk kwartier begint houdt alle nachten bruikbaar',async()=>{
  const now=zonedToUtc(2026,12,29,2,7),days=40,history=new History(null),windows=[];
  const row=(id,at,state)=>({entity_id:id,last_changed:new Date(at).toISOString(),state});
  // De laadpaal meldt onafgebroken 0 W (dus alleen de begintoestand); het huis meldt elke 5 minuten.
  const reader={history:async(ids,start,end)=>{windows.push([start,end]);const house=[];for(let t=start;t<end;t+=300000)house.push(row('sensor.huis',t,'200'));return [house,[row('sensor.laadpaal',start,'0')]];}};
  const states={'sensor.huis':{attributes:{unit_of_measurement:'W'}},'sensor.laadpaal':{attributes:{unit_of_measurement:'W'}}};
  await backfill({reader,history,config:{entities:{house:'sensor.huis',charger:'sensor.laadpaal'}},states,finite,now,days});
  assert.equal(windows.length,days);assert.ok(windows.every(([a,b],i)=>a%QUARTER===0&&b-a<=24*HOUR&&(i===0||a===windows[i-1][1])));assert.equal(windows.at(-1)[1],now);
  for(const back of [1,2,20]){const from=zonedToUtc(2026,12,29-back,0,0);assert.equal(history.quarters('charger',from,from+6*HOUR).size,24,String(back));}
  const report=standbyReport(history,now,{chargerConfigured:true});
  assert.ok(report.recentNights>=6);assert.equal(report.referenceNights,28);assert.equal(report.status,'normal');
});
