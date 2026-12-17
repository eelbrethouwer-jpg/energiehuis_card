'use strict';
// RC3: tegenproef op verouderde gegevens, periodegrenzen (maand/dag/DST), vaste kosten, negatieve waarden en budgetstatus. Alleen fictieve testdata.
const test=require('node:test'),assert=require('node:assert/strict');
const {analyze,validateConfig}=require('../agent/lib.cjs');
const {budgetOf}=require('../agent/advice-view.cjs');
const base=()=>validateConfig({homeAssistantUrl:'http://homeassistant.local:8123',monthlyTargetEur:200,fixedMonthlyEur:10,
  entities:{net:'sensor.net',solar:'',charger:'',price:'',house:'',practice:'',waterToday:'',gasToday:'',electricityCostToday:'sensor.ct',electricityCostMonth:'sensor.cm',electricityCostYear:'sensor.cy',gasCostMonth:'sensor.gm',cupraSoc:'sensor.soc'}});
const st=(state,at)=>({state:String(state),last_reported:at,last_updated:at,attributes:{}});
const iso=ms=>new Date(ms).toISOString();
const NOW=Date.parse('2026-12-16T12:00:00Z'),MIN=60000;
test('kostensensoren (melden alleen bij verandering) blijven 3 uur geldig; een vermogenssensor van 3 uur niet',()=>{
  const r=analyze({'sensor.net':st(500,iso(NOW-180*MIN)),'sensor.cm':st(80,iso(NOW-180*MIN)),'sensor.gm':st(20,iso(NOW-180*MIN))},base(),NOW);
  assert.equal(r.readings.net.quality,'stale');assert.equal(r.readings.electricityCostMonth.quality,'measured');assert.equal(r.costs.knownMonthly,110);assert.equal(r.costs.complete,true);
});
test('kostensensor ouder dan costSensorMaxAgeMinutes (6 uur) is verouderd: kosten onbekend, geen verzonnen bedrag',()=>{
  const r=analyze({'sensor.cm':st(80,iso(NOW-400*MIN)),'sensor.gm':st(20,iso(NOW-400*MIN))},base(),NOW);
  assert.equal(r.readings.electricityCostMonth.quality,'stale');assert.equal(r.costs.knownMonthly,null);assert.equal(r.costs.complete,false);
  assert.equal(budgetOf({costs:r.costs}).status,'onbekend');
});
test('maandwissel: een maandwaarde van 31 december 23:50 (NL) telt op 1 januari 00:10 NIET mee (vorige periode)',()=>{
  const now=Date.parse('2026-12-31T23:10:00Z');   // 1 jan 00:10 lokaal
  const r=analyze({'sensor.cm':st(190,iso(Date.parse('2026-12-31T22:50:00Z'))),'sensor.gm':st(30,iso(Date.parse('2026-12-31T22:55:00Z')))},base(),now);
  assert.equal(r.readings.electricityCostMonth.quality,'stale');assert.equal(r.readings.electricityCostMonth.reason,'previous_period');assert.equal(r.costs.knownMonthly,null);
  const fresh=analyze({'sensor.cm':st(0,iso(now-5*MIN)),'sensor.gm':st(0,iso(now-5*MIN))},base(),now);assert.equal(fresh.costs.knownMonthly,10);   // alleen de vaste kosten
});
test('maandgrens volgt de Nederlandse kalender, niet UTC: 30 nov 23:30Z is al 1 dec lokaal',()=>{
  const now=Date.parse('2026-12-01T01:00:00Z');
  assert.equal(analyze({'sensor.cm':st(50,iso(Date.parse('2026-11-30T23:30:00Z')))},base(),now).readings.electricityCostMonth.quality,'measured');   // 1 dec 00:30 lokaal = zelfde maand
  assert.equal(analyze({'sensor.cm':st(50,iso(Date.parse('2026-11-30T22:30:00Z')))},base(),now).readings.electricityCostMonth.quality,'stale');   // 30 nov 23:30 lokaal
});
test('dagwisseling bij zomertijd/wintertijd: dagteller van de vorige lokale dag is verouderd',()=>{
  const now=Date.parse('2026-10-25T02:00:00Z');   // 25 okt, dag van 25 uur (klok terug om 01:00Z)
  const c=base();c.entities.electricityCostToday='sensor.ct';
  assert.equal(analyze({'sensor.ct':st(3,iso(Date.parse('2026-10-24T22:10:00Z')))},c,now).readings.electricityCostToday.quality,'measured');   // 25 okt 00:10 CEST
  assert.equal(analyze({'sensor.ct':st(3,iso(Date.parse('2026-10-24T21:50:00Z')))},c,now).readings.electricityCostToday.quality,'stale');      // 24 okt 23:50 CEST
});
test('vaste kosten: één keer bijgeteld, niet bij onbekende stroomkosten en niet als ze al in de sensoren zitten',()=>{
  const s={'sensor.cm':st(80,iso(NOW-MIN)),'sensor.gm':st(20,iso(NOW-MIN))};
  assert.equal(analyze(s,base(),NOW).costs.knownMonthly,110);
  const inc=base();inc.fixedCostsIncludedInSensors=true;assert.equal(analyze(s,inc,NOW).costs.knownMonthly,100);
  assert.equal(analyze({},base(),NOW).costs.knownMonthly,null);
  assert.equal(analyze({'sensor.gm':st(20,iso(NOW-MIN))},base(),NOW).costs.knownMonthly,null);   // gas zonder stroom: geen halve som
});
test('onbruikbare waarden worden nooit als 0 geteld: unknown, unavailable, NaN, lege tekst, toekomstige tijdstempel',()=>{
  for(const v of ['unknown','unavailable','NaN','','abc','Infinity']){const r=analyze({'sensor.cm':st(v,iso(NOW-MIN))},base(),NOW);assert.equal(r.readings.electricityCostMonth.value,null,v);assert.equal(r.costs.knownMonthly,null,v);}
  assert.equal(analyze({'sensor.cm':st(5,iso(NOW+10*MIN))},base(),NOW).readings.electricityCostMonth.quality,'stale');
});
test('negatieve maandkosten (teruglevering) zijn geldig en geven geen overschrijding',()=>{
  const r=analyze({'sensor.cm':st(-12.5,iso(NOW-MIN)),'sensor.gm':st(30,iso(NOW-MIN))},base(),NOW);
  assert.equal(r.costs.knownMonthly,27.5);const b=budgetOf({costs:r.costs});assert.equal(b.status,'op_koers');
});
test('SoC: 2 uur oud blijft bruikbaar (charging.socMaxAgeMinutes=180), 4 uur oud niet; vermogenssensor blijft op 30 minuten',()=>{
  const c=base();
  assert.equal(analyze({'sensor.soc':st(40,iso(NOW-120*MIN))},c,NOW).readings.cupraSoc.quality,'measured');
  assert.equal(analyze({'sensor.soc':st(40,iso(NOW-240*MIN))},c,NOW).readings.cupraSoc.quality,'stale');
  c.charging.socMaxAgeMinutes=30;assert.equal(analyze({'sensor.soc':st(40,iso(NOW-120*MIN))},c,NOW).readings.cupraSoc.quality,'stale');
});
test('configuratie: nieuwe grenzen worden gevalideerd en hebben veilige standaarden',()=>{
  const ok=base();assert.equal(ok.costSensorMaxAgeMinutes,360);assert.equal(ok.charging.socMaxAgeMinutes,180);
  const raw={homeAssistantUrl:'http://homeassistant.local:8123',entities:{}};
  assert.throws(()=>validateConfig({...raw,costSensorMaxAgeMinutes:0}),/costSensorMaxAgeMinutes/);
  assert.throws(()=>validateConfig({...raw,costSensorMaxAgeMinutes:5000}),/costSensorMaxAgeMinutes/);
  assert.throws(()=>validateConfig({...raw,charging:{socMaxAgeMinutes:0}}),/socMaxAgeMinutes/);
  assert.doesNotThrow(()=>validateConfig({...raw,sensorMaxAgeMinutes:1000}));   // bestaande configuraties met een groter sensorvenster blijven geldig
});
test('budgetstatus: grenzen 80% en 100%, onvolledig, en een ondergrens die het budget al haalt is overschreden',()=>{
  const b=(known,complete,target=200)=>budgetOf({costs:{knownMonthly:known,targetEur:target,complete}});
  assert.equal(b(159.99,true).status,'op_koers');assert.equal(b(160,true).status,'let_op');assert.equal(b(199.99,true).status,'let_op');assert.equal(b(200,true).status,'overschreden');
  assert.equal(b(50,false).status,'onvolledig');assert.equal(b(250,false).status,'overschreden');assert.equal(b(null,false).status,'onbekend');
  assert.equal(budgetOf(null).status,'onbekend');assert.equal(budgetOf({costs:{knownMonthly:5,targetEur:NaN}}).status,'onbekend');
});
