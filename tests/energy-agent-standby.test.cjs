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
    for(let i=-1;i<=24;i++){ // ook het kwartier voor en na de nacht, nodig voor de marge rond het laden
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

test('kort laden kost alleen de kwartieren eromheen, een hele nacht laden de hele nacht',()=>{
  // Drie nachten even laden.
  const history=build((back,i)=>back<3?{house:600,charger:i===10?7000:0}:{});
  const report=standbyReport(history,morning());
  assert.equal(report.status,'normal');assert.equal(report.recentNights,7);assert.equal(report.nights.at(-1).hours,3,'van kwartier 12 tot en met 23');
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

test('kwartieren met een onbekende laadpaal tellen niet mee, ook niet als het huis daar laag was',()=>{
  // Kwartier 8 t/m 11 zonder laadpaalmeting, met een laag huisverbruik; kwartier 7 en 12 zijn marge.
  const report=standbyReport(build((back,i)=>back<7&&i>=7&&i<13?{house:20,charger:i>=8&&i<12?null:0}:{house:200}),morning());
  assert.equal(report.recentNights,7);assert.equal(report.currentW,200);assert.equal(report.nights.at(-1).hours,2.75);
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

test('laden dat binnen hetzelfde kwartier stopt laat dat kwartier en de marge vervallen',()=>{
  const history=build((back,i)=>back<7&&i>=7&&i<=9?{house:20}:{house:200});
  assert.equal(standbyReport(history,morning()).currentW,20,'zonder laden telt de lage waarde');
  for(let back=0;back<7;back++){
    const at=zonedToUtc(2026,12,29-back,2,0)+5*60000;
    history.record({at:new Date(at).toISOString(),powerW:{charger:7000},readings:{}});
    history.record({at:new Date(at+7*60000).toISOString(),powerW:{charger:0},readings:{}});
  }
  const report=standbyReport(history,morning());
  assert.equal(report.recentNights,7);assert.equal(report.currentW,200);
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

// ---- Deels bruikbare nachten
const reasons=report=>report.nights.map(n=>n.reason);
test('elke nacht deels laden: de rest van de nacht telt, een echte stijging wordt gemeld',()=>{
  // Laden van 00.00 tot 03.00; na de marge blijft 03.15 tot 06.00 over. Tijdens het laden is de huiswaarde onbetrouwbaar laag.
  const run=rise=>standbyReport(build((back,i)=>i<12?{charger:7000,house:5}:{house:200+(back<7?rise:0)}),morning());
  const up=run(50);assert.deepEqual([up.status,up.currentW,up.referenceW,up.recentNights,up.referenceNights],['rising',250,200,7,28]);
  assert.equal(up.nights.at(-1).hours,2.75);assert.equal(run(0).status,'normal');
});

test('een hele nacht laden of te weinig rust telt niet mee, met reden',()=>{
  const all=standbyReport(build(()=>({charger:7000})),morning());
  assert.deepEqual([all.status,all.currentW,all.recentNights],['learning',null,0]);assert.ok(reasons(all).every(r=>r==='charging'));assert.equal(all.nights.length,14);
  // Rust van 04.00 tot 06.00 is met de marge maar 1 uur en 45 minuten; vanaf 03.45 is het precies 2 uur.
  assert.equal(standbyReport(build((back,i)=>i<16?{charger:7000}:{}),morning()).recentNights,0);
  assert.equal(standbyReport(build((back,i)=>i<15?{charger:7000}:{}),morning()).recentNights,7);
});

test('één ontbrekend kwartier van laadpaal, huis of praktijk kost niet de hele nacht',()=>{
  for(const gap of [{charger:null},{house:null}]){const report=standbyReport(build((back,i)=>i===10?gap:{}),morning());assert.equal(report.recentNights,7,JSON.stringify(gap));assert.equal(report.status,'normal');}
});

test('redenen: laden onbekend, te weinig metingen en praktijk onbekend',()=>{
  const last=values=>standbyReport(build(values),morning()).nights.at(-1).reason;
  assert.equal(last(()=>({charger:null})),null,'zonder laadpaal is er niets uit te sluiten');
  assert.equal(standbyReport(build(()=>({charger:null})),morning(),{chargerConfigured:true}).nights.at(-1).reason,'charger_unknown');
  assert.equal(last((back,i)=>back===0&&i%6===0?{charger:null}:{}),'charger_unknown');
  assert.equal(last((back,i)=>back===0&&i>3?{house:null}:{}),'house_net_missing','geen huismeting en geen net om mee te rekenen');
  assert.equal(last((back,i)=>back===0&&i%2?{house:null}:{}),'few_measurements','de helft van een lange periode is te weinig');
});

test('laden over middernacht of vlak na 06.00 uur kost ook het eerste of laatste kwartier',()=>{
  const history=build(()=>({})),midnight=zonedToUtc(2026,12,29,0,0),six=zonedToUtc(2026,12,29,6,0);
  history.setQuarter('charger',midnight-QUARTER,7000);history.setQuarter('charger',midnight-24*HOUR-QUARTER,0);history.setQuarter('charger',six,7000);
  assert.equal(standbyReport(history,morning()).nights.at(-1).hours,5.5);
  const gap=build((back,i)=>i===24?{charger:null}:{});assert.equal(standbyReport(gap,morning()).nights.at(-1).hours,5.75,'onbekend na 06.00 uur kost de marge');
});

test('zomer- en wintertijd: nachten van 5 en 7 uur worden op kloktijd vergeleken',()=>{
  for(const [y,m,d,hours] of [[2027,3,28,5],[2026,10,25,7]]){
    const history=new History(null),now=zonedToUtc(y,m,d,9,0);
    for(let back=40;back>=0;back--)for(let t=zonedToUtc(y,m,d-back,0,0)-QUARTER;t<=zonedToUtc(y,m,d-back,6,0);t+=QUARTER){
      // Na 04.00 uur kloktijd draait er elke nacht iets extra; laden tot 03.00 uur.
      const late=t>=zonedToUtc(y,m,d-back,4,0);
      history.setQuarter('charger',t,t<zonedToUtc(y,m,d-back,1,0)?7000:0);history.setQuarter('house',t,(late?300:200)+(back<7?50:0));
    }
    const report=standbyReport(history,now);
    assert.equal(report.recentNights,7);assert.equal(report.status,'rising');assert.equal(report.currentW-report.referenceW,50);
    assert.equal(report.nights.at(-1).hours,hours-1.25);
  }
});

test('korte nachten geven geen valse stijging, ook niet als het huis tegen de ochtend meer verbruikt',()=>{
  // Referentie: hele nachten van 200 W met 300 W na 04.00 uur. Laatste week: alleen 03.45 tot 06.00 uur over.
  const house=(i,rise)=>(i>=14?300:200)+rise,run=rise=>standbyReport(build((back,i)=>back<7&&i<14?{charger:7000}:{house:house(i,back<7?rise:0)}),morning());
  const same=run(0);assert.equal(same.recentNights,7);assert.equal(same.currentW,300,'zelf hoger dan een hele nacht');assert.equal(same.referenceW,300,'maar zo is het in dit tijdvak altijd');assert.equal(same.status,'normal');
  assert.equal(run(50).status,'rising');
});

test('nachten zonder genoeg gedeelde kwartieren worden niet vergeleken',()=>{
  // Eerder alleen de vroege nacht vrij, nu alleen de late.
  const report=standbyReport(build((back,i)=>(back<7?i<12:i>=12)?{charger:7000}:{house:back<7?300:200}),morning());
  assert.equal(report.recentNights,7);assert.equal(report.referenceNights,28);assert.equal(report.status,'insufficient');assert.equal(report.currentW,300);assert.equal(report.referenceW,null);
});

test('korte nachten met koelkast en pomp: zelden een valse stijging, een echte wordt gevonden',()=>{
  let seed=11;const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
  const trial=rise=>{
    const shift=Array.from({length:45},()=>[rnd()*60,rnd()*90]);
    return standbyReport(build((back,i)=>{const m=i*15+rnd()*15,on=(k,p,d)=>((m+shift[back][k])%p)/p<d;const w=180+rnd()*10+(on(0,60,.4)?80:0)+(on(1,90,.35)?70:0)+(i>=16?45:0)+(back<7?rise:0);return back<7&&i<15?{charger:7000,house:w}:{house:w};}),morning()).status;
  };
  const count=rise=>Array.from({length:60},()=>trial(rise)).filter(s=>s==='rising').length;
  const wrong=count(0),found=count(60);assert.ok(wrong<=1,'vals '+wrong);assert.ok(found>=48,'gevonden '+found);
});

test('een later ingestelde praktijkmeter wordt alsnog ingelezen; zonder die historie telt geen nacht',async()=>{
  // Verzonnen maand: huis en laadpaal in de historie sinds de 5e, de praktijk pas sinds de 17e; laden op oneven dagen en vanaf de 17e elke nacht.
  const now=zonedToUtc(2026,11,19,15,0),free=[6,8,10,12,14,16],dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-standby-')),entities={net:'sensor.net',solar:'sensor.zon',charger:'sensor.laadpaal',house:'sensor.huis',practice:'sensor.praktijk'};
  const at=t=>{const d=Number(new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',day:'numeric'}).format(t)),q=Math.round((t-zonedToUtc(2026,11,d,0,0))/QUARTER),practice=q>36&&q<60?1500:40,charger=q>=4&&q<16&&!free.includes(d)?7000:0,house=260+(q%3)*30+practice;return {d,practice,charger,house,solar:0,net:house+charger};};
  try{
    const history=new History(path.join(dir,'state.history.json'));
    for(let t=zonedToUtc(2026,11,5,0,0);t<now;t+=QUARTER){const v=at(t);for(const c of Object.keys(entities))if(c!=='practice'||v.d>=17)history.setQuarter(c,t,v[c]);}
    history.data.backfilledAt='2026-11-08T09:00:00.000Z';
    const before=standbyReport(history,now,{chargerConfigured:true});
    assert.deepEqual([before.status,before.recentNights,before.referenceNights,before.weeks.length,before.practice],['learning',0,0,0,'excluded']);assert.ok(reasons(before).includes('practice_unknown'));
    let calls=0;const states=Object.fromEntries(Object.values(entities).map(id=>[id,{state:'0',attributes:{unit_of_measurement:'W'}}]));
    const reader={states:async()=>states,history:async(ids,start,end)=>{calls++;return end<=zonedToUtc(2026,11,5,0,0)?[]:Object.entries(entities).map(([c,id])=>{const rows=[];for(let t=Math.max(start,zonedToUtc(2026,11,5,0,0));t<end;t+=QUARTER)rows.push({entity_id:id,last_changed:new Date(t).toISOString(),state:String(at(t)[c])});return rows;}).filter(r=>r.length);}};
    const agent=()=>new EnergyAgent({config:{entities,historyBackfillDays:28,sensorMaxAgeMinutes:30,features:{}},reader,store:Object.assign(new JsonStore(path.join(dir,'state.json')),{data:null}),history,clock:()=>now,logger:{error(){}}});
    assert.equal((await agent().backfill()).status,'done');assert.equal(calls,28);
    const after=standbyReport(history,now,{chargerConfigured:true});assert.ok(after.recentNights>=2);assert.ok(after.referenceNights>=4);assert.ok(!reasons(after).includes('practice_unknown'));
    assert.equal((await agent().backfill()).status,'skipped');assert.equal(calls,28,'niet elke start opnieuw');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

// ---- Huissensor die 's nachts zwijgt: net min laadpaal
const silent=(extra={})=>(back,i)=>({house:null,net:310,charger:0,practice:60,...(typeof extra==='function'?extra(back,i):extra)});
const night=(values,options)=>{const r=standbyReport(build(values),morning(),{chargerConfigured:true,...options});return {...r.nights.at(-1),practice:r.practice,report:r};};

test('huissensor zwijgt: net min laadpaal zonder praktijk, zichtbaar als berekend en niet bewaard',()=>{
  const history=build(silent()),report=standbyReport(history,morning(),{chargerConfigured:true});
  assert.deepEqual([report.status,report.currentW,report.recentNights,report.practice],['normal',250,7,'excluded']);
  assert.equal(report.nights.at(-1).calculated,24);assert.equal(history.hourly('house',0,morning()).length,0,'niet als meting opgeslagen');
  assert.equal(standbyReport(build(silent(back=>back<7?{net:360}:{})),morning(),{chargerConfigured:true}).status,'rising');
});
test('berekenen kan alleen met net, laadpaal en praktijk en zonder zon; anders onbekend met reden',()=>{
  assert.equal(night(silent({net:null})).reason,'house_net_missing');
  assert.equal(night(silent({charger:null})).reason,'house_net_missing');
  assert.equal(night(silent({charger:7000})).reason,'charging');
  assert.equal(night(silent(back=>back===0?{practice:null}:{})).reason,'practice_unknown');
  assert.equal(night(silent({solar:40})).reason,'house_missing','de zon meet toch iets');
  assert.equal(night(silent({net:20})).reason,'house_missing','negatief is geen verbruik');
  assert.equal(night(silent({solar:0})).watts,250);
  assert.equal(night(silent({practice:null})).practice,'not_subtracted');
  assert.equal(night(silent({practice:null}),{practiceConfigured:true}).practice,'unknown');
});
test('praktijk in de huissensor onbekend: gemeten en berekend lopen nooit door elkaar',()=>{
  const r=standbyReport(build((back,i)=>silent()(back,i).house===null&&back%2?silent()(back,i):{...silent()(back,i),house:310}),morning(),{chargerConfigured:true});
  assert.equal(r.practice,'excluded');assert.ok(r.nights.every(n=>n.watts===250&&n.calculated===24));
  const gemeten=standbyReport(build(silent({house:310})),morning(),{chargerConfigured:true});
  assert.equal(gemeten.practice,'unknown');assert.equal(gemeten.currentW,310);assert.equal(gemeten.nights.at(-1).calculated,0);
});
test('zomer: na zonsopkomst voor 06.00 uur wordt niets berekend; klokwissels tellen 5 en 7 uur',()=>{
  const {sunIsDown}=require('../agent/energy/sun.cjs');
  for(const [y,m,d,total] of [[2027,6,24,24],[2027,3,28,20],[2026,10,25,28]]){
    const history=new History(null),now=zonedToUtc(y,m,d,9,0);
    for(let back=9;back>=0;back--)for(let t=zonedToUtc(y,m,d-back,0,0)-QUARTER;t<=zonedToUtc(y,m,d-back,6,0);t+=QUARTER)for(const [c,v] of [['net',310],['charger',0],['practice',60]])history.setQuarter(c,t,v);
    const n=standbyReport(history,now,{chargerConfigured:true}).nights.at(-1);
    assert.equal(n.watts,250);assert.equal(n.hours,total/4);
    if(m===6){assert.ok(n.calculated>=18&&n.calculated<24,String(n.calculated));assert.equal(sunIsDown(zonedToUtc(y,m,d,5,30)),false);}else assert.equal(n.calculated,total);
  }
});
test('waarschuwing als de huissensor vijf van de zeven nachten zwijgt, niet als alles stil lag',()=>{
  const of=(values,options)=>standbyReport(build(values),morning(),{chargerConfigured:true,...options}),list=r=>adviceList({now:morning(),latest:{at:new Date(morning()).toISOString(),patterns:{standby:r}}});
  const five=of((back,i)=>back<5?silent()(back,i):{});assert.equal(five.houseMissingNights,5);assert.equal(five.houseSensorSilent,true);
  assert.deepEqual(list(five).map(a=>a.id),['house-sensor-night']);
  assert.equal(of((back,i)=>back<4?silent()(back,i):{}).houseSensorSilent,false);
  assert.deepEqual(list(of(back=>back<7?{house:null,charger:null}:{})),[],'alles lag stil');
  assert.equal(of(silent(),{houseDerived:true}).houseSensorSilent,false,'er is geen huissensor ingesteld');
});
test('andere sensor op een kanaal: opnieuw inlezen, alleen lege kwartieren, daarna niet meer',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-wissel-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const now=morning(),from=now-24*HOUR,history=new History(path.join(dir,'h.json'),{clock:()=>now});let reads=0;
  const make=house=>{
    const agent=Object.create(EnergyAgent.prototype);
    Object.assign(agent,{config:{entities:{house},historyBackfillDays:1},history,clock:()=>now,logger:{error(m,e){throw Error(m+e);}},backfillInflight:null,tools:{invoke:async(tool,ids,s,e)=>{
      if(tool==='ha.states')return Object.fromEntries(['sensor.oud','sensor.nieuw'].map(id=>[id,{attributes:{unit_of_measurement:'W'}}]));
      reads++;return ids.map(id=>Array.from({length:Math.ceil((e-s)/QUARTER)},(_,i)=>({entity_id:id,state:id==='sensor.nieuw'?'300':i<8?'unavailable':'500',last_changed:new Date(s+i*QUARTER).toISOString()})));
    }}});return agent;
  };
  // Opslag van beta.24: het kanaal staat als ingelezen genoteerd, zonder sensornaam.
  history.data.backfilledChannels=['house'];
  await make('sensor.oud').backfill();assert.equal(reads,1);assert.equal(history.quarters('house',from,from+2*HOUR).size,0);
  assert.equal((await make('sensor.oud').backfill()).status,'skipped');
  await make('sensor.nieuw').backfill();assert.equal(reads,2);
  assert.ok([...history.quarters('house',from,from+2*HOUR).values()].every(v=>v.value===300));assert.equal(history.quarters('house',from,from+2*HOUR).size,8);
  assert.equal(history.quarters('house',from+3*HOUR,from+3*HOUR+QUARTER).values().next().value.value,500,'bestaande meting blijft');
  assert.deepEqual(new History(path.join(dir,'h.json')).data.backfilledSources,{house:'sensor.nieuw'});
  assert.equal((await make('sensor.nieuw').backfill()).status,'skipped');
});
