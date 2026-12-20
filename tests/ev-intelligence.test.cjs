// Uitsluitend synthetische fixtures. Geen HA, geen netwerk.
const test=require('node:test');
const assert=require('node:assert/strict');
const {validateVehicle,usable,numeric,STATUS}=require('../agent/predictive/vehicle-validator.cjs');
const ev=require('../agent/predictive/ev-intelligence.cjs');
const NOW=Date.parse('2026-12-19T12:00:00Z'),H=3600e3,iso=ms=>new Date(NOW+ms).toISOString();
const field=(value,ago=-0.5*H)=>({value,measuredAt:iso(ago)});
const good=(over={})=>({now:NOW,times:{lastContact:iso(-0.5*H),portalFile:iso(-0.4*H),receipt:iso(-0.3*H)},
  fields:{socPct:field(60),capacityKwh:field(58.95),availableKwh:field(35),targetPct:field(80)},...over});
const status=(r,k)=>r.fields[k].status;

test('alles actueel en onderling consistent: bruikbaar', () => {
  const r=validateVehicle({...good(),config:{definitionsProven:true}});
  assert.equal(r.quality,STATUS.CURRENT);assert.equal(r.usableForAdvice,true);assert.ok(usable(r,'socPct'));
});
test('ontbrekende of niet-beschikbare sensoren worden nooit nul', () => {
  for(const v of [undefined,null,'unavailable','unknown','','none']){
    const r=validateVehicle(good({fields:{socPct:{value:v,measuredAt:iso(-1000)}}}));
    assert.equal(status(r,'socPct'),STATUS.UNAVAILABLE);assert.equal(r.fields.socPct.value,null);assert.equal(r.usableForAdvice,false);
  }
  assert.equal(numeric('abc'),null);assert.equal(numeric(true),null);assert.equal(numeric('0'),0);assert.equal(numeric('50,8'),50.8);
});
test('actuele portaalverbinding maakt verouderde voertuigdata niet actueel', () => {
  const r=validateVehicle(good({times:{lastContact:iso(-30*H),portalFile:iso(-0.1*H),receipt:iso(-0.1*H)}}));
  assert.equal(r.layers.vehicleReport.status,STATUS.STALE);assert.equal(r.layers.portalFile.status,STATUS.CURRENT);assert.equal(r.usableForAdvice,false);
});
test('elke tijdlaag afzonderlijk: veld, voertuig, portaalbestand, ontvangst', () => {
  assert.equal(status(validateVehicle(good({fields:{socPct:field(60,-20*H)}})),'socPct'),STATUS.STALE);
  assert.equal(validateVehicle(good({times:{lastContact:iso(-0.1*H),portalFile:iso(-20*H),receipt:iso(-0.1*H)}})).layers.portalFile.status,STATUS.STALE);
  assert.equal(validateVehicle(good({times:{lastContact:iso(-0.1*H),portalFile:iso(-0.1*H),receipt:iso(-5*H)}})).layers.receipt.status,STATUS.STALE);
});
test('tijdstempels uit de toekomst zijn tegenstrijdig; kleine klokafwijking niet', () => {
  assert.equal(validateVehicle(good({times:{lastContact:iso(+60000),portalFile:iso(-1000),receipt:iso(-1000)}})).layers.vehicleReport.status,STATUS.CONFLICTING);
  assert.equal(validateVehicle(good({times:{lastContact:iso(+2000),portalFile:iso(+2000),receipt:iso(+2000)}})).layers.vehicleReport.status,STATUS.CURRENT);
});
test('tijdketen: ontvangst ouder dan portaalbestand is tegenstrijdig', () => {
  const r=validateVehicle(good({times:{lastContact:iso(-0.1*H),portalFile:iso(-0.1*H),receipt:iso(-1*H)}}));
  assert.equal(r.quality,STATUS.CONFLICTING);assert.ok(r.reasons.some(x=>/tijdketen/.test(x)));
});
test('waarden buiten het aannemelijke bereik zijn tegenstrijdig en leveren geen waarde', () => {
  for(const [k,v] of [['socPct',140],['socPct',-1],['capacityKwh',5],['capacityKwh',900]]){
    const r=validateVehicle(good({fields:{[k]:field(v)}}));assert.equal(status(r,k),STATUS.CONFLICTING);assert.equal(r.fields[k].value,null);
  }
});
test('veld zonder eigen meettijd is niet verifieerbaar, niet actueel', () => {
  const r=validateVehicle(good({fields:{socPct:60}}));assert.equal(status(r,'socPct'),STATUS.UNVERIFIABLE);assert.equal(r.usableForAdvice,false);
});
test('voorbeeld 58,95 kWh / 50,8 kWh / 92%: niet verifieerbaar, geen conclusie over gezondheid', () => {
  const r=validateVehicle(good({fields:{socPct:field(92),capacityKwh:field(58.95),availableKwh:field(50.8)}}));
  const c=r.consistency.find(x=>x.check==='soc_capaciteit_energie');
  assert.equal(c.status,STATUS.UNVERIFIABLE);assert.equal(c.impliedPct,86.2);
  assert.equal(ev.neededEnergy({validation:r,targetPct:100,definitionsProven:false}).value,null);
  assert.equal(ev.capacityTrend([{at:'2026-01-01',capacityKwh:58.95}]).status,'insufficient_data');
});
test('bewezen definities: afwijking tussen SoC en energie is tegenstrijdig', () => {
  const r=validateVehicle({...good({fields:{socPct:field(92),capacityKwh:field(58.95),availableKwh:field(50.8)}}),config:{definitionsProven:true}});
  assert.equal(r.consistency[0].status,STATUS.CONFLICTING);assert.equal(r.usableForAdvice,false);
});
test('onbekende huidige tijd is onbekend, nooit bruikbaar', () => {assert.equal(validateVehicle({fields:{},times:{}}).usableForAdvice,false);});

test('benodigde laadenergie alleen bij bewezen definities en actuele data', () => {
  const v=validateVehicle({...good({fields:{socPct:field(40),capacityKwh:field(60),targetPct:field(80)}}),config:{definitionsProven:true}});
  const r=ev.neededEnergy({validation:v,definitionsProven:true,efficiency:0.9});
  assert.ok(Math.abs(r.batteryKwh-24)<1e-9);assert.ok(Math.abs(r.gridKwh-24/0.9)<1e-9);assert.equal(r.kind,'estimate');
  assert.equal(ev.neededEnergy({validation:v,definitionsProven:false}).value,null);
  const old=validateVehicle({...good({times:{lastContact:iso(-30*H),portalFile:iso(-1),receipt:iso(-1)},fields:{socPct:field(40),capacityKwh:field(60),targetPct:field(80)}}),config:{definitionsProven:true}});
  assert.equal(ev.neededEnergy({validation:old,definitionsProven:true}).value,null);
  assert.equal(ev.neededEnergy({validation:v,targetPct:30,definitionsProven:true}).value,0,'laaddoel onder SoC: geen laadbehoefte, wel een waarde 0 (geen gok)');
});
test('laadrendement: alleen dezelfde sessie en vergelijkbare meetmomenten', () => {
  const s={id:'S1',alfen:{sessionId:'S1',kwh:20,startAt:'2026-12-19T01:00:00Z',endAt:'2026-12-19T04:00:00Z'},car:{sessionId:'S1',kwh:18,startAt:'2026-12-19T01:02:00Z',endAt:'2026-12-19T04:03:00Z'}};
  const r=ev.sessionEfficiency({session:s});assert.ok(Math.abs(r.value-0.9)<1e-9);assert.ok(Math.abs(r.lossKwh-2)<1e-9);assert.equal(r.kind,'measurement');
  assert.equal(ev.sessionEfficiency({session:{...s,car:{...s.car,sessionId:'S2'}}}).value,null);
  assert.equal(ev.sessionEfficiency({session:{...s,car:{...s.car,endAt:'2026-12-19T07:00:00Z'}}}).value,null);
  assert.equal(ev.sessionEfficiency({session:{...s,car:{...s.car,kwh:25}}}).status,STATUS.CONFLICTING);
  assert.equal(ev.sessionEfficiency({session:{...s,alfen:{...s.alfen,kwh:1}}}).value,null);
  assert.equal(ev.sessionEfficiency({}).value,null);
});
test('verbruik en kosten per 100 km; te korte afstand en teruglopende teller geven geen waarde', () => {
  const a={at:'2026-12-01T08:00:00Z',odometerKm:10000,consumedKwh:500},b={at:'2026-12-02T08:00:00Z',odometerKm:10100,consumedKwh:517};
  const r=ev.consumptionPer100km({from:a,to:b,avgPriceEurKwh:0.25});assert.equal(r.value,17);assert.equal(r.costPer100Eur,4.25);
  assert.equal(ev.consumptionPer100km({from:a,to:{...b,odometerKm:10005}}).value,null);
  assert.equal(ev.consumptionPer100km({from:a,to:{...b,consumedKwh:400}}).value,null);
  assert.equal(ev.consumptionPer100km({from:b,to:a}).value,null);
  assert.equal(ev.consumptionPer100km({from:a,to:{...b,odometerKm:undefined}}).value,null);
});
test('capaciteitsontwikkeling: pas na genoeg metingen en periode, en alleen als gerapporteerd', () => {
  const pts=n=>Array.from({length:n},(_,i)=>({at:new Date(Date.UTC(2026,0,1+i*10)).toISOString(),capacityKwh:58.9+(i%2)*0.1}));
  assert.equal(ev.capacityTrend(pts(3)).status,'insufficient_data');
  const r=ev.capacityTrend(pts(10));assert.equal(r.status,'reported_only');assert.match(r.note,/geen bewijs/);
});
test('de modules doen geen netwerk, bestands- of servicecall', () => {
  const fs=require('node:fs');
  for(const f of ['vehicle-validator','ev-intelligence'])assert.doesNotMatch(fs.readFileSync(`${__dirname}/../agent/predictive/${f}.cjs`,'utf8'),/require\((['"])(node:)?(fs|http|https|net|child_process)\1\)|callService|call_service|fetch\(/);
});
