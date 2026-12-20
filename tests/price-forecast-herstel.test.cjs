'use strict';
// Regressietests herstelronde r2 (review ChatGPT/Codex). Uitsluitend synthetische fixtures.
const test=require('node:test');
const assert=require('node:assert/strict');
const F=require('../agent/predictive/price-forecast.cjs');
const A=require('../agent/predictive/charging-advisor.cjs');
const E=require('../agent/predictive/forecast-evaluation.cjs');
const {localParts}=require('../agent/energy/time.cjs');
const H=3600e3,Q=900000,DAY=24*H;
const NOW=Date.parse('2026-12-19T12:00:00Z'),DEPART=Date.parse('2026-12-21T07:00:00Z');
const slot=(start,price,minutes=15)=>({start,durationMinutes:minutes,priceEurKwh:price});
const slots=(start,hours,price)=>Array.from({length:hours*4},(_,i)=>slot(start+i*Q,typeof price==='function'?price(start+i*Q):price));
const shape=t=>{const l=localParts(t);return (F.dayType(t)==='offday'?0.12:0.18)+(l.hour>=17&&l.hour<=20?0.08:0);};
const history=(from,days)=>Array.from({length:days*24},(_,i)=>({t:from+i*H,p:shape(from+i*H)}));
const fcHours=(from,n,price,spread=0.03)=>Array.from({length:n},(_,i)=>({kind:'forecast',start:from+i*H,price,low:price-spread,high:price+spread}));
const fc=hours=>({status:'ok',hours,generatedAt:NOW,asOf:NOW,explanation:'test',horizonHours:48});
const veh=(k=30)=>({usable:true,neededGridKwh:k});
const base=(o={})=>({now:NOW,departAt:DEPART,vehicle:veh(),maxChargeKw:11,known:slots(NOW,12,0.30),forecast:fc(fcHours(NOW+12*H,40,0.08)),settings:{},...o});

// B-1 ongeldige prijzen
test('B-1 null, lege, onleesbare en niet-numerieke prijzen worden geweigerd; nul en negatief blijven geldig', () => {
  for(const bad of [null,undefined,'',' ','abc','NaN',NaN,Infinity,true,false,[],{}]){
    assert.deepEqual(F.hourly([slot(NOW,bad,60)]),[],'hourly: '+String(bad));
    assert.equal(A.cheapest([slot(NOW,bad,60)],1,11,NOW,NOW+H).feasible,false,'cheapest: '+String(bad));
  }
  assert.deepEqual(F.hourly([slot(NOW,0,60)]).map(x=>x.p),[0]);assert.deepEqual(F.hourly([slot(NOW,-0.02,60)]).map(x=>x.p),[-0.02]);
  assert.deepEqual(F.hourly([slot(NOW,'0.21',60)]).map(x=>x.p),[0.21]);
  const z=A.cheapest([slot(NOW,0,60),slot(NOW+H,-0.05,60)],5,11,NOW,NOW+2*H);assert.ok(z.feasible);assert.ok(z.costEur<=0);
});
test('B-1 een tarief zonder geldige start of duur wordt geweigerd (null is geen tijdstip 0)', () => {
  for(const s of [{start:null,durationMinutes:60,priceEurKwh:0.2},{start:'',durationMinutes:60,priceEurKwh:0.2},{start:NOW,durationMinutes:null,priceEurKwh:0.2},{start:NOW,durationMinutes:0,priceEurKwh:0.2},{start:NOW,durationMinutes:-15,priceEurKwh:0.2}])
    assert.deepEqual(F.hourly([s]),[],JSON.stringify(s));
});
test('B-1 een ongeldige historieprijs telt niet mee in het profiel', () => {
  const h=history(NOW-28*DAY,28),dirty=h.map((r,i)=>i%5===0?{...r,p:null}:r);
  const a=F.buildProfile(dirty,NOW),b=F.buildProfile(h.filter((_,i)=>i%5!==0),NOW);
  assert.deepEqual(Object.keys(a.table).sort(),Object.keys(b.table).sort());
  const withStrings=h.map((r,i)=>i%7===0?{...r,p:''}:r);assert.ok(F.buildProfile(withStrings,NOW).ok);
});

// B-2 overlap en dubbeltelling
test('B-2 dubbele en overlappende tariefvakken tellen niet dubbel (uurgemiddelde en uurbezetting)', () => {
  const quarters=slots(NOW,1,0.2);
  assert.deepEqual(F.hourly([...quarters,...quarters]),F.hourly(quarters));
  assert.deepEqual(F.hourly([...quarters,slot(NOW,0.2,60)]).map(x=>x.p),[0.2]);
  const mixed=F.hourly([slot(NOW,0.2,60),slot(NOW+H,0.4,60),slot(NOW+H,0.4,60)]);assert.deepEqual(mixed.map(x=>x.p),[0.2,0.4]);
});
test('B-2 tegenstrijdige overlap is geen bevestigde prijs: dat deel wordt uitgesloten', () => {
  const h=F.hourly([slot(NOW,0.2,60),slot(NOW+30*60000,0.9,30)]);assert.deepEqual(h,[],'het conflictdeel maakt het uur onvolledig');
  const n=F.normalize([slot(NOW,0.2,60),slot(NOW+30*60000,0.9,30)]);assert.equal(n.conflicts,1);assert.ok(n.segments.every(s=>s.priceEurKwh===0.2&&s.start<NOW+30*60000));
});
test('B-2 cheapest() telt geen vermogen of kosten dubbel bij dubbele of overlappende vakken', () => {
  const once=slots(NOW,2,0.1),dup=[...once,...once],overlap=[...once,slot(NOW,0.1,60)];
  const a=A.cheapest(once,11,11,NOW,NOW+2*H),b=A.cheapest(dup,11,11,NOW,NOW+2*H),c=A.cheapest(overlap,11,11,NOW,NOW+2*H);
  assert.ok(Math.abs(a.costEur-b.costEur)<1e-9&&Math.abs(a.costEur-c.costEur)<1e-9);
  const tooMuch=A.cheapest(dup,30,11,NOW,NOW+2*H);assert.equal(tooMuch.feasible,false,'2 uur x 11 kW = 22 kWh; dubbele vakken geven geen 44');
  assert.ok(Math.abs(tooMuch.shortfallKwh-8)<1e-6);
  const conflict=A.cheapest([slot(NOW,0.1,60),slot(NOW,0.5,60)],11,11,NOW,NOW+H);assert.equal(conflict.feasible,false,'tegenstrijdige prijzen zijn geen bekend vak');
});

// B-3 gedeeltelijk bekende uren
test('B-3 gedeeltelijk bekend uur: bekende kwartieren blijven bevestigd, het onbekende deel is nooit bevestigd', () => {
  const now=NOW,known=slots(now,3,0.30).slice(0,-1);                       // bekend tot 14:45; kwartier 14:45-15:00 ontbreekt
  const r=F.forecast({known,history:history(now-28*DAY,28),now});
  const knownSeg=r.segments.filter(s=>s.kind==='known');assert.equal(knownSeg.length,11);assert.ok(knownSeg.every(s=>s.priceEurKwh===0.30));
  const rest=r.segments.find(s=>s.start===now+2.75*H);assert.ok(rest&&rest.kind==='forecast'&&rest.durationMinutes===15&&rest.low<=rest.priceEurKwh&&rest.priceEurKwh<=rest.high);
  const partial=r.hours.find(h=>h.start===now+2*H);assert.equal(partial.kind,'partial');assert.equal(partial.knownMinutes,45);assert.ok(Math.abs(partial.knownPrice-0.30)<1e-9);
  assert.equal(r.hours.filter(h=>h.kind==='known').length,2,'alleen volledig bekende uren zijn kind known');
});
test('B-3 zonder profiel blijft het bekende deel bevestigd en het onbekende deel een gat', () => {
  const known=slots(NOW,3,0.30).slice(0,-1),r=F.forecast({known,history:[],now:NOW});
  assert.equal(r.segments.filter(s=>s.kind==='known').length,11);assert.equal(r.segments.filter(s=>s.kind==='forecast').length,0);
});
test('B-3 de adviseur gebruikt gedeeltelijk bekende kwartieren als bekend en het resterende deel als verwachting', () => {
  const known=slots(NOW,2.75,0.30),f=F.forecast({known,history:history(NOW-28*DAY,28),now:NOW}),r=A.advise(base({known,forecast:f,vehicle:veh(10)}));
  assert.ok(r.bestKnown.blocks.every(b=>b.kind==='known'));
});

// B-4 nextKnownPriceAt
test('B-4 een verstreken of ongeldige nextKnownPriceAt geeft nooit WAIT_AND_RECHECK', () => {
  const short=slots(NOW,2,0.3);
  for(const n of [NOW-1,NOW-H,NOW,0,-5,NaN,Infinity,null,undefined,'morgen','2026-12-19T13:00:00Z',NOW+30*DAY,DEPART+H]){
    const r=A.advise(base({known:short,forecast:null,nextKnownPriceAt:n}));assert.notEqual(r.outcome,'WAIT_AND_RECHECK',String(n));
  }
  const ok=A.advise(base({known:short,forecast:null,nextKnownPriceAt:NOW+2*H}));assert.equal(ok.outcome,'WAIT_AND_RECHECK');assert.equal(ok.basis,'known_prices_pending');assert.ok(Date.parse(ok.recheckAt)<=NOW+2*H);
});
test('B-4 een verstreken nextKnownPriceAt bepaalt ook de herbeoordeling niet', () => {
  const r=A.advise(base({nextKnownPriceAt:NOW-H}));if(r.outcome==='WAIT_AND_RECHECK')assert.ok(Date.parse(r.recheckAt)>NOW);
});

// B-5 provenance
test('B-5 forecast-uitkomsten dragen generatedAt en asOf', () => {
  const r=F.forecast({known:slots(NOW,2,0.3),history:history(NOW-28*DAY,28),now:NOW});assert.equal(r.generatedAt,NOW);assert.equal(r.asOf,NOW);
  assert.equal(F.forecast({known:[],history:[],now:NOW}).generatedAt,NOW);
});
test('B-5 snapshotDecision controleert de tijdsprovenance', () => {
  const advice=A.advise(base()),f=F.forecast({known:slots(NOW,12,0.3),history:history(NOW-28*DAY,28),now:NOW});
  assert.ok(E.snapshotDecision({id:'d',decidedAt:NOW,advice,forecast:f}));
  assert.throws(()=>E.snapshotDecision({id:'d',decidedAt:NOW,advice,forecast:{...f,generatedAt:undefined,asOf:undefined}}),/generatedAt|provenance|herkomst/i);
  assert.throws(()=>E.snapshotDecision({id:'d',decidedAt:NOW,advice,forecast:{...f,generatedAt:NOW+1000}}),/na het beslismoment/);
  assert.throws(()=>E.snapshotDecision({id:'d',decidedAt:NOW,advice,forecast:{...f,asOf:NOW+1000}}),/na het beslismoment/);
  assert.throws(()=>E.snapshotDecision({id:'d',decidedAt:NOW,advice:{...advice,asOf:NOW+1000},forecast:f}),/na het beslismoment/);
  assert.throws(()=>E.snapshotDecision({id:'d',decidedAt:NOW,advice,forecast:{...f,generatedAt:NOW-8*DAY}}),/te oud|verouderd/);
  assert.throws(()=>E.snapshotDecision({id:'d',decidedAt:NOW,advice,forecast:{...f,generatedAt:'gisteren'}}),/generatedAt|provenance|herkomst/i);
  assert.equal(A.advise(base()).asOf,NOW);
});

// B-6 onveranderlijk
test('B-6 beslisrecords zijn diep onveranderlijk en geïsoleerd van de invoer', () => {
  const advice=A.advise(base()),f=F.forecast({known:slots(NOW,12,0.3),history:history(NOW-28*DAY,28),now:NOW}),alt={blocks:[{start:'x'}]};
  const rec=E.snapshotDecision({id:'d',decidedAt:NOW,advice,forecast:f,alternative:alt});
  const before=JSON.stringify(rec);
  assert.throws(()=>{rec.forecastHours[0].price=9;},TypeError);assert.throws(()=>{rec.advisedBlocks.push({});},TypeError);assert.throws(()=>{rec.alternative.blocks[0].start='y';},TypeError);
  assert.throws(()=>{rec.id='x';},TypeError);
  f.hours.forEach(h=>{h.price=99;});advice.predicted&&(advice.predicted.blocks=[]);alt.blocks[0].start='z';
  assert.equal(JSON.stringify(rec),before,'latere wijziging van de invoer raakt het record niet');
  assert.ok(Object.isFrozen(rec.forecastHours)&&Object.isFrozen(rec.forecastHours[0])&&Object.isFrozen(rec.advisedBlocks));
});
test('B-6 evaluateDecision wijzigt het record en de werkelijke prijzen niet', () => {
  const rec=E.snapshotDecision({id:'d',decidedAt:NOW,advice:A.advise(base()),forecast:fc(fcHours(NOW+12*H,40,0.08))}),actual=Array.from({length:60},(_,i)=>({t:Math.ceil(NOW/H)*H+i*H,p:0.2})),a=JSON.stringify(actual),r=JSON.stringify(rec);
  E.evaluateDecision(rec,actual,NOW+80*H);assert.equal(JSON.stringify(actual),a);assert.equal(JSON.stringify(rec),r);
});

// B-7 behoud van eerdere waarborgen
test('B-7 pessimistische drempel, maximale wachtrondes, laatste veilige start en terugval blijven behouden', () => {
  assert.equal(A.advise(base()).outcome,'WAIT_AND_RECHECK');
  const noisy=A.advise(base({forecast:fc(fcHours(NOW+12*H,40,0.27,0.05))}));assert.equal(noisy.outcome,'NOW_OR_KNOWN_WINDOW');assert.match(noisy.reason,/onzeker of te klein/);
  assert.equal(A.advise(base({settings:{waitCount:6}})).outcome,'NOW_OR_KNOWN_WINDOW');
  const late=Date.parse('2026-12-21T03:00:00Z');assert.equal(A.advise(base({now:late,known:slots(late,3,0.3),forecast:fc(fcHours(late+3*H,10,0.05))})).outcome,'NOW_OR_KNOWN_WINDOW');
  const r=A.advise(base());assert.ok(Date.parse(r.latestSafeStart)>NOW&&Date.parse(r.recheckAt)<=Date.parse(r.latestSafeStart));
  for(const forecast of [null,{status:'uncertain',hours:[]}])assert.equal(A.advise(base({forecast})).outcome,'NOW_OR_KNOWN_WINDOW');
  assert.equal(A.advise(base({vehicle:{usable:false,neededGridKwh:30}})).outcome,'UNCERTAIN');
  assert.equal(A.advise(base()).automaticAction,false);
});
test('B-7 de herstelde modules blijven vrij van netwerk-, bestands- en servicecalls', () => {
  const fs=require('node:fs');
  for(const f of ['price-forecast','charging-advisor','forecast-evaluation'])assert.doesNotMatch(fs.readFileSync(`${__dirname}/../agent/predictive/${f}.cjs`,'utf8'),/require\((['"])(node:)?(fs|http|https|net|child_process)\1\)|callService|call_service|fetch\(|writeFile/);
});
