'use strict';
// A4/A5: prijsvalidatie (eenheden, negatieve prijzen, tijdzone, gaten, zomer-/wintertijd), persoonlijke Cupra-behoefte en financiële zelfcontrole. Fictieve testdata.
const test=require('node:test'),assert=require('node:assert/strict');
const {validatePriceEntity}=require('../agent/energy/price-validation.cjs');
const {personalNeed}=require('../agent/energy/cupra.cjs');
const {planSessions}=require('../agent/energy/charging.cjs');
const H=3600000,Q=900000;
const ent=(now,{unit='EUR/kWh',n=30,step=H,price=i=>0.2,fmt=t=>new Date(t).toISOString(),from=-H,state='0.2',age=60000,extra={}}={})=>({state:String(state),last_updated:new Date(now-age).toISOString(),attributes:{unit_of_measurement:unit,forecast:Array.from({length:n},(_,i)=>({start_time:fmt(now+from+i*step),price:price(i)})),...extra}});
const codes=r=>r.findings.map(f=>f.code);
const NOW=Date.parse('2026-12-16T11:00:00Z');   // 12:00 lokaal
test('eenheden: EUR/kWh, ct/kWh en EUR/MWh worden juist omgerekend; ontbrekende of vreemde eenheid wordt niet blind vertrouwd',()=>{
  assert.equal(validatePriceEntity(ent(NOW),NOW).level,'valid');
  const ct=validatePriceEntity(ent(NOW,{unit:'ct/kWh',price:()=>21,state:21}),NOW);assert.equal(ct.level,'valid');assert.ok(Math.abs(ct.priceRange.median-0.21)<1e-9);
  const mwh=validatePriceEntity(ent(NOW,{unit:'EUR/MWh',price:()=>210,state:210}),NOW);assert.equal(mwh.level,'valid');assert.ok(Math.abs(mwh.priceRange.median-0.21)<1e-9);
  const none=validatePriceEntity(ent(NOW,{unit:''}),NOW);assert.equal(none.level,'uncertain');assert.ok(codes(none).includes('unit_assumed'));
  const bad=validatePriceEntity(ent(NOW,{unit:'',price:()=>210,state:210}),NOW);assert.equal(bad.level,'invalid');assert.ok(codes(bad).includes('implausible_raw'));
  const odd=validatePriceEntity(ent(NOW,{unit:'foo/bar',price:()=>0.2}),NOW);assert.equal(odd.level,'uncertain');
  const wrong=validatePriceEntity(ent(NOW,{unit:'EUR/kWh',price:()=>21,state:21}),NOW);assert.equal(wrong.level,'invalid');assert.ok(codes(wrong).includes('implausible_raw'),'21 €/kWh is een vergeten ct/kWh');
});
test('negatieve prijzen zijn geldig en blijven negatief; verouderd of ontbrekend is ongeldig',()=>{
  const neg=validatePriceEntity(ent(NOW,{price:i=>i<5?-0.04:0.2,state:-0.04}),NOW);assert.equal(neg.level,'valid');assert.ok(neg.priceRange.min<0);
  assert.equal(validatePriceEntity(ent(NOW,{age:5*H}),NOW).level,'invalid');
  assert.equal(validatePriceEntity(null,NOW).level,'invalid');
  assert.equal(validatePriceEntity({state:'unavailable',attributes:{}},NOW).level,'invalid');
  assert.equal(validatePriceEntity({state:'0.2',last_updated:new Date(NOW-1000).toISOString(),attributes:{unit_of_measurement:'EUR/kWh'}},NOW).level,'invalid');
});
test('tijdvensters: tijdzone ontbreekt, gaten, raster en morgen-na-15-uur worden gemeld',()=>{
  const naive=validatePriceEntity(ent(NOW,{fmt:t=>new Date(t).toISOString().replace('Z','').slice(0,19)}),NOW);assert.equal(naive.level,'uncertain');assert.ok(codes(naive).includes('no_timezone'));
  const offset=validatePriceEntity(ent(NOW,{fmt:t=>new Date(t).toISOString().replace('Z','+00:00')}),NOW);assert.ok(!codes(offset).includes('no_timezone'));
  const f=ent(NOW);f.attributes.forecast.splice(8,4);const gap=validatePriceEntity(f,NOW);assert.ok(codes(gap).includes('gaps'));assert.equal(gap.level,'uncertain');
  const off=validatePriceEntity(ent(NOW,{from:-H+7*60000}),NOW);assert.ok(codes(off).includes('off_grid'));
  const after=Date.parse('2026-12-16T14:30:00Z');   // 15:30 lokaal, geen prijzen voor morgen
  const late=validatePriceEntity(ent(after,{n:8}),after);assert.ok(codes(late).includes('tomorrow_missing'));assert.equal(late.level,'uncertain');
  const early=validatePriceEntity(ent(NOW,{n:8}),NOW);assert.ok(codes(early).includes('tomorrow_pending'));assert.equal(early.level,'valid','vóór de middag is het ontbreken van morgen normaal');
  const mismatch=validatePriceEntity(ent(NOW,{state:'0.35'}),NOW);assert.ok(codes(mismatch).includes('state_mismatch'));
});
test('zomer-/wintertijd: dagen van 23 en 25 uur zijn geldig; een dag met 20 uur wordt gemeld',()=>{
  const at=Date.parse('2026-10-24T20:00:00Z');   // 22:00 lokaal; 25 oktober heeft 25 uur
  const winter=validatePriceEntity(ent(at,{n:60,from:-H*2}),at);assert.ok(!codes(winter).includes('day_length'),JSON.stringify(winter.findings));
  const spring=Date.parse('2026-03-27T20:00:00Z');   // 29 maart heeft 23 uur
  assert.ok(!codes(validatePriceEntity(ent(spring,{n:60,from:-H*2}),spring)).includes('day_length'));
  const broken=ent(at,{n:60,from:-H*2});broken.attributes.forecast=broken.attributes.forecast.filter((x,i)=>!(i>=8&&i<28)||i%7===0);
  assert.ok(codes(validatePriceEntity(broken,at)).includes('day_length')||codes(validatePriceEntity(broken,at)).includes('gaps'));
});
test('Cupra: persoonlijke laadbehoefte uit SoC, accucapaciteit en streefniveau; nooit een aangenomen capaciteit',()=>{
  const ok=personalNeed({soc:35,socFresh:true,batteryKwh:55,targetSoc:80});assert.equal(ok.status,'ready');assert.ok(Math.abs(ok.neededKwh-24.75)<1e-9);
  assert.equal(personalNeed({soc:35,socFresh:true,batteryKwh:null,targetSoc:80}).status,'not_configured');
  assert.equal(personalNeed({soc:35,socFresh:true,batteryKwh:55,targetSoc:null}).status,'not_configured');
  assert.equal(personalNeed({soc:35,socFresh:false,batteryKwh:55,targetSoc:80}).status,'no_soc');
  assert.equal(personalNeed({soc:130,socFresh:true,batteryKwh:55,targetSoc:80}).status,'no_soc');
  assert.equal(personalNeed({soc:82,socFresh:true,batteryKwh:55,targetSoc:80}).status,'no_need');
});
const cheapNight=(now,fn)=>{const f=[];for(let i=0;i<12;i++)f.push({start_date:new Date(now+i*H).toISOString(),end_date:new Date(now+(i+1)*H).toISOString(),price:fn(i)});return {state:String(f[0].price),last_updated:new Date(now-60000).toISOString(),attributes:{unit_of_measurement:'EUR/kWh',forecast:f}};};
const settings=over=>({enabled:true,departureTime:'07:00',sessionKwh:[30,40],maxChargeKw:6.7,efficiency:0.9,exportValueEurKwh:null,priceMaxAgeMinutes:180,useObservedPower:true,...over});
const N2=Date.parse('2026-12-16T20:00:00Z');
test('laadplan: persoonlijke behoefte gaat voor; 30/40 kWh blijven als referentie; bedragen kloppen in hele centen',()=>{
  const p=planSessions({priceEntity:cheapNight(N2,i=>i<2?0.30:i<8?0.1234:0.25),settings:settings({personal:{neededKwh:24.75,label:'Persoonlijk: 35% → 80%',soc:35,targetSoc:80,batteryKwh:55}}),solar:null,now:N2});
  assert.equal(p.status,'ready');assert.deepEqual(p.sessions.map(s=>s.kind),['personal','reference','reference']);
  const s=p.sessions[0];assert.equal(s.feasible,true);assert.ok(Math.abs(s.kwhIntoBattery-24.75)<1e-9);assert.ok(Math.abs(s.lossKwh-(24.75/0.9-24.75))<1e-6);
  assert.equal(s.financialCheck.ok,true);
  const b=s.blocks.reduce((a,x)=>a+x.kwh,0);assert.ok(Math.abs(b-24.75)<0.01);
  assert.ok(Math.abs(s.costEur-s.blocks.reduce((a,x)=>a+x.costEur,0))<1e-6,'totaal = som van de blokken');
  assert.equal(s.savingEurRounded,Math.max(0,Math.round(s.directCostEur*100)-Math.round(s.costEur*100))/100,'verschil uit afgeronde bedragen');
  assert.ok(Math.abs(s.avgPriceEurKwh-0.1234)<1e-6,'alle uren in de goedkoopste prijsklasse');
});
test('laadplan: negatieve prijzen worden benut en geven een lagere of negatieve kostenpost',()=>{
  const p=planSessions({priceEntity:cheapNight(N2,i=>i>=3&&i<7?-0.05:0.25),settings:settings({personal:{neededKwh:20,label:'Persoonlijk',soc:40,targetSoc:80,batteryKwh:50}}),solar:null,now:N2});
  const s=p.sessions[0];assert.equal(s.feasible,true);assert.ok(s.costEur<0,'laden tegen negatieve prijs levert geld op: '+s.costEur);assert.ok(s.savingEur>0);
});
test('laadplan: ongeldige prijsvalidatie = geen laadadvies; onzekere validatie wordt als aanname getoond',()=>{
  const entity=cheapNight(N2,()=>0.2);
  const invalid=planSessions({priceEntity:entity,settings:settings({priceValidation:{level:'invalid',findings:[{severity:'error',code:'unit_unknown',message:'Eenheid onbekend.'}]}}),solar:null,now:N2});
  assert.equal(invalid.status,'invalid_prices');assert.match(invalid.reason,/Eenheid onbekend/);assert.match(invalid.reason,/Geen laadadvies/);
  const unsure=planSessions({priceEntity:entity,settings:settings({priceValidation:{level:'uncertain',findings:[{severity:'warn',code:'no_timezone',message:'Tijdstippen zonder tijdzone.'}]}}),solar:null,now:N2});
  assert.equal(unsure.status,'ready');assert.match(unsure.assumptions.join(' '),/Prijscontrole: Tijdstippen zonder tijdzone/);
});
