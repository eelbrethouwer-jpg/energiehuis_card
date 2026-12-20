// Regressietests herstelronde r2 (review ChatGPT/Codex). Uitsluitend synthetische fixtures.
const test=require('node:test');
const assert=require('node:assert/strict');
const {validateVehicle,STATUS}=require('../agent/predictive/vehicle-validator.cjs');
const ev=require('../agent/predictive/ev-intelligence.cjs');
const NOW=Date.parse('2026-12-19T12:00:00Z'),H=3600e3,iso=ms=>new Date(NOW+ms).toISOString();
const field=(value,ago=-0.5*H)=>({value,measuredAt:iso(ago)});
const times=(c=-0.5*H,p=-0.4*H,r=-0.3*H)=>({lastContact:iso(c),portalFile:iso(p),receipt:iso(r)});

// A-1: ontbrekende tellers tellen nooit als nul mee (null-null en 10100-null waren numeriek geldig)
test('A-1 ontbrekende kilometerstand of verbruikteller in een momentopname geeft geen waarde', () => {
  const full={at:'2026-12-01T08:00:00Z',odometerKm:10000,consumedKwh:500},later={at:'2026-12-02T08:00:00Z',odometerKm:10100,consumedKwh:517};
  const variants={'beginstand ontbreekt':{from:{...full,odometerKm:null},to:later},'eindstand ontbreekt':{from:full,to:{...later,odometerKm:undefined}},
    'verbruikteller begin ontbreekt':{from:{...full,consumedKwh:null},to:later},'verbruikteller eind ontbreekt':{from:full,to:{...later,consumedKwh:null}},
    'beide tellers ontbreken':{from:{at:full.at},to:{at:later.at}},'tekst in plaats van getal':{from:{...full,odometerKm:'onbekend'},to:later},'lege string':{from:{...full,consumedKwh:''},to:later},'unavailable':{from:{...full,odometerKm:'unavailable'},to:later}};
  for(const [name,v] of Object.entries(variants)){const r=ev.consumptionPer100km(v);assert.equal(r.value,null,name);assert.ok(r.reason,name);assert.equal(r.km,undefined,name+': geen afstand uit een ontbrekende teller');}
  assert.equal(ev.consumptionPer100km({from:full,to:later}).value,17,'volledige invoer blijft werken');
});
test('A-1 een geldige 0-kWh of 0-km teller blijft een echte waarde (nul is geen ontbrekend)', () => {
  const a={at:'2026-12-01T08:00:00Z',odometerKm:0,consumedKwh:0},b={at:'2026-12-02T08:00:00Z',odometerKm:100,consumedKwh:17};
  assert.equal(ev.consumptionPer100km({from:a,to:b}).value,17);
});
test('A-1 sessieenergie: ontbrekende of lege teller is geen nul', () => {
  const s={id:'S',alfen:{sessionId:'S',kwh:20,startAt:'2026-12-19T01:00:00Z',endAt:'2026-12-19T04:00:00Z'},car:{sessionId:'S',kwh:18,startAt:'2026-12-19T01:00:00Z',endAt:'2026-12-19T04:00:00Z'}};
  for(const bad of [null,undefined,'',' ','unavailable','abc',NaN,true,[]]){
    assert.equal(ev.sessionEfficiency({session:{...s,car:{...s.car,kwh:bad}}}).value,null,String(bad));
    assert.equal(ev.sessionEfficiency({session:{...s,alfen:{...s.alfen,kwh:bad}}}).value,null,String(bad));
  }
});

// A-2: omgekeerde of ongeldige tijdsintervallen
test('A-2 een laadsessie met omgekeerd, nul- of onleesbaar interval wordt geweigerd', () => {
  const ok={id:'S',alfen:{sessionId:'S',kwh:20,startAt:'2026-12-19T01:00:00Z',endAt:'2026-12-19T04:00:00Z'},car:{sessionId:'S',kwh:18,startAt:'2026-12-19T01:00:00Z',endAt:'2026-12-19T04:00:00Z'}};
  assert.ok(ev.sessionEfficiency({session:ok}).value>0.8,'geldige sessie blijft werken');
  const swap=(who,start,end)=>({...ok,[who]:{...ok[who],startAt:start,endAt:end}});
  const cases={'Alfen omgekeerd':swap('alfen','2026-12-19T04:00:00Z','2026-12-19T01:00:00Z'),'Cupra omgekeerd':swap('car','2026-12-19T04:00:00Z','2026-12-19T01:00:00Z'),
    'Alfen nulduur':swap('alfen','2026-12-19T01:00:00Z','2026-12-19T01:00:00Z'),'Cupra nulduur':swap('car','2026-12-19T01:00:00Z','2026-12-19T01:00:00Z'),
    'onleesbaar begin':swap('alfen','nu','2026-12-19T04:00:00Z'),'onleesbaar eind':swap('car','2026-12-19T01:00:00Z','later'),
    'onrealistisch lang (10 dagen)':{...ok,alfen:{...ok.alfen,endAt:'2026-12-29T01:00:00Z'},car:{...ok.car,endAt:'2026-12-29T01:00:00Z'}}};
  for(const [name,s] of Object.entries(cases)){const r=ev.sessionEfficiency({session:s});assert.equal(r.value,null,name);assert.ok(r.reason,name);}
});
test('A-2 omgekeerde momentopnamen voor verbruik worden geweigerd', () => {
  const a={at:'2026-12-02T08:00:00Z',odometerKm:10100,consumedKwh:517},b={at:'2026-12-01T08:00:00Z',odometerKm:10000,consumedKwh:500};
  assert.equal(ev.consumptionPer100km({from:a,to:b}).value,null);assert.equal(ev.consumptionPer100km({from:a,to:{...a}}).value,null);
});

// A-3: chronologie van veldmeting en voertuigrapportage (alleen waar dezelfde keten is verklaard)
test('A-3 veldmeting NA het voertuigcontact is tegenstrijdig als de velden uit hetzelfde voertuigrapport komen', () => {
  const input={now:NOW,times:times(-2*H,-1.9*H,-1.8*H),fields:{socPct:field(60,-0.5*H)},config:{fieldsFromVehicleReport:true}};
  const r=validateVehicle(input);assert.equal(r.fields.socPct.status,STATUS.CONFLICTING);assert.equal(r.usableForAdvice,false);assert.ok(r.reasons.some(x=>/chronologie|voertuigrapport/i.test(x)));
});
test('A-3 veldmeting voor of op het voertuigcontact blijft geldig; zonder verklaarde keten wordt niets aangenomen', () => {
  const ok=validateVehicle({now:NOW,times:times(-0.5*H,-0.4*H,-0.3*H),fields:{socPct:field(60,-0.6*H)},config:{fieldsFromVehicleReport:true}});
  assert.equal(ok.fields.socPct.status,STATUS.CURRENT);
  const unclaimed=validateVehicle({now:NOW,times:times(-2*H,-1.9*H,-1.8*H),fields:{socPct:field(60,-0.5*H)}});
  assert.equal(unclaimed.fields.socPct.status,STATUS.CURRENT,'zonder verklaring dat het dezelfde keten is, geen conclusie');
});
test('A-3 een veldmeting die na de ontvangst in Home Assistant zou liggen is onmogelijk bij dezelfde keten', () => {
  const r=validateVehicle({now:NOW,times:times(-3*H,-2.9*H,-2.8*H),fields:{socPct:field(60,-0.1*H)},config:{fieldsFromVehicleReport:true}});
  assert.equal(r.fields.socPct.status,STATUS.CONFLICTING);
});
