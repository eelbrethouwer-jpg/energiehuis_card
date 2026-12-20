// Uitsluitend synthetische fixtures. Advies is data; er wordt niets uitgevoerd.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const A=require('../agent/predictive/charging-advisor.cjs');
const E=require('../agent/predictive/forecast-evaluation.cjs');
const F=require('../agent/predictive/price-forecast.cjs');
const {localParts}=require('../agent/energy/time.cjs');
const H=3600e3,DAY=24*H,Q=900000;
const NOW=Date.parse('2026-12-19T12:00:00Z'),DEPART=Date.parse('2026-12-21T07:00:00Z');
const slots=(start,hours,price)=>Array.from({length:hours*4},(_,i)=>({start:start+i*Q,durationMinutes:15,priceEurKwh:typeof price==='function'?price(start+i*Q):price}));
const veh=(kwh=30)=>({usable:true,neededGridKwh:kwh});
const fcHours=(from,hours,price,spread=0.03)=>Array.from({length:hours},(_,i)=>({kind:'forecast',start:from+i*H,price,low:price-spread,high:price+spread}));
const fc=(hours)=>({status:'ok',hours,generatedAt:NOW,asOf:NOW,explanation:'test',horizonHours:48});      // r2: tijdsprovenance is verplicht voor snapshotDecision
const KNOWN_END=NOW+12*H;
const base=(over={})=>({now:NOW,departAt:DEPART,vehicle:veh(),maxChargeKw:11,known:slots(NOW,12,0.30),forecast:fc(fcHours(KNOWN_END,40,0.08)),settings:{},...over});

test('wachten als de verwachte besparing ook pessimistisch groot genoeg is; vergelijkt met de beste bekende sessie', () => {
  const r=A.advise(base());
  assert.equal(r.outcome,'WAIT_AND_RECHECK');assert.equal(r.automaticAction,false);assert.equal(r.advisoryOnly,true);
  assert.ok(Math.abs(r.bestKnown.costEur-9)<1e-6);assert.ok(r.predicted.pessimisticSavingEur>=1);assert.ok(r.predicted.expectedSavingEur>r.predicted.pessimisticSavingEur);
  assert.ok(Date.parse(r.recheckAt)>NOW&&Date.parse(r.recheckAt)<=Date.parse(r.latestSafeStart));
  assert.ok(Date.parse(r.latestSafeStart)>NOW);assert.match(r.predicted.explanation,/test/);
});
test('niet wachten als de besparing binnen de onzekerheid valt', () => {
  const r=A.advise(base({forecast:fc(fcHours(KNOWN_END,40,0.27,0.05))}));
  assert.equal(r.outcome,'NOW_OR_KNOWN_WINDOW');assert.match(r.reason,/onzeker of te klein/);assert.ok(r.bestKnown.feasible);
});
test('vergelijkt met de beste bekende haalbare sessie, niet met de huidige prijs: bekend goedkoop venster later vandaag', () => {
  const known=slots(NOW,12,t=>t>=NOW+6*H&&t<NOW+9*H?0.05:0.40);        // nu duur, over 6 uur bekend goedkoop
  const r=A.advise(base({known,forecast:fc(fcHours(KNOWN_END,40,0.20))}));
  assert.equal(r.outcome,'NOW_OR_KNOWN_WINDOW');
  assert.ok(r.bestKnown.costEur<30*0.06);assert.ok(r.bestKnown.blocks.every(b=>Date.parse(b.start)>=NOW+6*H&&Date.parse(b.end)<=NOW+9*H+1000));
});
test('voorspelde goedkope sessie wordt nooit als bekend gepresenteerd', () => {
  const r=A.advise(base());assert.ok(r.predicted.blocks.some(b=>b.kind==='forecast'));assert.ok(r.bestKnown.blocks.every(b=>b.kind==='known'));
});
test('voorkomt eindeloos wachten: maximum aantal keren en laatste veilige start', () => {
  assert.equal(A.advise(base({settings:{waitCount:6}})).outcome,'NOW_OR_KNOWN_WINDOW');
  assert.match(A.advise(base({settings:{waitCount:6}})).reason,/Maximaal aantal/);
  const late=Date.parse('2026-12-21T03:00:00Z');                    // laatste veilige start is ~03:16: geen tijd voor herbeoordeling
  const r=A.advise(base({now:late,known:slots(late,3,0.3),forecast:fc(fcHours(late+3*H,10,0.05))}));
  assert.equal(r.outcome,'NOW_OR_KNOWN_WINDOW');
});
test('onvoldoende tijd om het doel te halen: direct laden, nooit wachten', () => {
  const r=A.advise(base({vehicle:veh(60),departAt:NOW+4*H}));
  assert.equal(r.outcome,'NOW_OR_KNOWN_WINDOW');assert.equal(r.timeCritical,true);assert.equal(r.shortfall,true);assert.match(r.reason,/Te weinig tijd/);
});
test('afwijkend (laag) laadvermogen verlengt de laadduur en vervroegt de laatste veilige start', () => {
  const fast=A.advise(base({maxChargeKw:11})),slow=A.advise(base({maxChargeKw:3.7}));
  assert.ok(slow.chargeHours>fast.chargeHours*2.9);assert.ok(Date.parse(slow.latestSafeStart)<Date.parse(fast.latestSafeStart));
});
test('configureerbare tijdsmarge verschuift de laatste veilige start', () => {
  const a=A.advise(base({settings:{marginMin:30}})),b=A.advise(base({settings:{marginMin:120}}));
  assert.equal(Date.parse(a.latestSafeStart)-Date.parse(b.latestSafeStart),90*60000);
});
test('onbetrouwbare accustatus, onbekende vertrektijd of onbekend vermogen: UNCERTAIN, nooit een nieuw uitsteladvies', () => {
  for(const o of [{vehicle:{usable:false,neededGridKwh:30,reason:'verouderd'}},{vehicle:{usable:true,neededGridKwh:null}},{vehicle:null},{departAt:undefined},{departAt:NOW-1},{maxChargeKw:undefined},{maxChargeKw:0},{now:undefined}]){
    const r=A.advise(base(o));assert.equal(r.outcome,'UNCERTAIN',JSON.stringify(o));assert.equal(r.automaticAction,false);assert.equal(r.predicted,undefined);
  }
});
test('geen bekende prijzen: UNCERTAIN; geen betrouwbare verwachting: bestaand gedrag (bekend venster)', () => {
  assert.equal(A.advise(base({known:[]})).outcome,'UNCERTAIN');
  for(const forecast of [null,{status:'uncertain',hours:[]},{status:'known_only',hours:[]}])assert.equal(A.advise(base({forecast})).outcome,'NOW_OR_KNOWN_WINDOW');
});
test('onverwachte prijsstijging bij herbeoordeling: de beste bekende sessie wint, niet de oude verwachting', () => {
  const later=NOW+H,known=slots(later,20,0.35);                     // prijzen zijn gestegen en nu bevestigd
  const r=A.advise(base({now:later,known,forecast:fc(fcHours(later+20*H,20,0.08)),settings:{waitCount:1}}));
  assert.ok(['WAIT_AND_RECHECK','NOW_OR_KNOWN_WINDOW'].includes(r.outcome));assert.ok(r.bestKnown.costEur>=30*0.35-1e-6);
  const certain=A.advise(base({now:later,known:slots(later,45,0.35),forecast:fc(fcHours(later+45*H,5,0.08))}));
  assert.equal(certain.outcome,'NOW_OR_KNOWN_WINDOW');assert.match(certain.reason,/bekend/);
});
test('bekende prijzen dekken de laadduur nog niet: wachten op nieuwe bevestigde prijzen, niet op een voorspelling', () => {
  const r=A.advise(base({known:slots(NOW,2,0.3),vehicle:veh(30),nextKnownPriceAt:NOW+2*H,forecast:null}));
  assert.equal(r.outcome,'WAIT_AND_RECHECK');assert.equal(r.basis,'known_prices_pending');
  assert.equal(A.advise(base({known:slots(NOW,2,0.3),forecast:null})).outcome,'NOW_OR_KNOWN_WINDOW');
});
test('negatieve en nulprijzen worden juist gekozen; kosten volgen de werkelijke kwartierprijzen', () => {
  const known=slots(NOW,12,t=>t>=NOW+2*H&&t<NOW+6*H?-0.02:0.20);
  const r=A.advise(base({known,forecast:null,vehicle:veh(30)}));
  assert.equal(r.outcome,'NOW_OR_KNOWN_WINDOW');assert.ok(r.bestKnown.costEur<0.1);
  const cost=A.cheapest(slots(NOW,1,t=>t===NOW?0.1:0.2),2,4,NOW,NOW+H);assert.ok(Math.abs(cost.costEur-(1*0.1+1*0.2))<1e-9);
});
test('sessies van 30 en 40 kWh krijgen elk hun kosten op de bekende kwartierprijzen', () => {
  const r=A.advise(base({known:slots(NOW,12,0.25),forecast:null}));
  assert.ok(Math.abs(r.perSession['30'].costEur-7.5)<1e-9);assert.ok(Math.abs(r.perSession['40'].costEur-10)<1e-9);
});
test('ontbrekende kwartierprijzen: de bekende sessie gebruikt alleen echt bekende vakken', () => {
  const known=slots(NOW,12,0.2).filter((_,i)=>i%2===0);              // elk tweede kwartier ontbreekt
  const r=A.cheapest(known,10,11,NOW,NOW+12*H);assert.ok(r.blocks.every(b=>b.kind==='known'));
  assert.ok(r.blocks.reduce((s,b)=>s+b.kwh,0)<=10+1e-9);
});
test('geen apparaatbediening, servicecalls, netwerk of opslag in de adviesmodules', () => {
  for(const f of ['charging-advisor','forecast-evaluation'])assert.doesNotMatch(fs.readFileSync(`${__dirname}/../agent/predictive/${f}.cjs`,'utf8'),/require\((['"])(node:)?(fs|http|https|net|child_process)\1\)|callService|call_service|fetch\(|writeFile/);
});

// ---- Evaluatie (B4)
const mkHist=(from,days,fn)=>Array.from({length:days*24},(_,i)=>({t:from+i*H,p:fn(from+i*H)}));
const shape=t=>{const l=localParts(t),off=F.dayType(t)==='offday';return (off?0.12:0.18)+(l.hour>=17&&l.hour<=20?0.08:0)+(l.hour>=11&&l.hour<=14?-0.05:0);};
test('beslismoment wordt vastgelegd; een later gemaakte verwachting wordt geweigerd', () => {
  const advice=A.advise(base());
  const rec=E.snapshotDecision({id:'d1',decidedAt:NOW,advice,forecast:{...base().forecast,generatedAt:NOW-1000},knownSlots:base().known});
  assert.equal(rec.outcome,'WAIT_AND_RECHECK');assert.ok(Object.isFrozen(rec));assert.ok(rec.forecastHours.length>0);
  assert.throws(()=>E.snapshotDecision({id:'d2',decidedAt:NOW,advice,forecast:{...base().forecast,generatedAt:NOW+1000}}),/na het beslismoment/);
  assert.throws(()=>E.snapshotDecision({decidedAt:NOW}),/verplicht/);
});
test('evaluatie wacht op verstreken uren en geeft redenen bij afwijking', () => {
  const rec=E.snapshotDecision({id:'d1',decidedAt:NOW,advice:A.advise(base()),forecast:base().forecast,knownSlots:base().known});
  assert.equal(E.evaluateDecision(rec,[],NOW).status,'pending');
  const end=NOW+60*H,actual=Array.from({length:60},(_,i)=>({t:Math.ceil(NOW/H)*H+i*H,p:0.20}));
  const r=E.evaluateDecision(rec,actual,end);
  assert.equal(r.status,'evaluated');assert.ok(r.maeEurKwh>0.1);assert.ok(r.biasEurKwh>0.1);assert.ok(r.reasons.some(x=>/hoger/.test(x)));assert.equal(r.kind,'estimate');
  assert.equal(E.evaluateDecision(rec,actual.slice(0,5),end).status,'insufficient_actuals');
});
test('backtest: te weinig historie geeft geen leerresultaat', () => {
  const r=E.backtest({history:mkHist(NOW-10*DAY,10,shape),startAt:NOW-10*DAY,endAt:NOW});
  assert.equal(r.status,'insufficient_data');assert.match(r.verdict,/geen leerresultaat/);assert.equal(r.proposal,undefined);
});
test('backtest is chronologisch: toekomstige data verandert eerdere uitkomsten niet', () => {
  const from=Date.parse('2026-10-01T00:00:00Z'),all=mkHist(from,60,shape),cutoff=from+45*DAY;
  const a=E.backtest({history:all.filter(r=>r.t<cutoff),startAt:from+14*DAY,endAt:cutoff});
  const poisoned=all.map(r=>r.t>=cutoff?{...r,p:99}:r);
  const b=E.backtest({history:poisoned,startAt:from+14*DAY,endAt:cutoff});
  assert.equal(a.status,'ok');assert.deepEqual(a,b);assert.equal(a.noLookAhead,true);
});
test('backtest: model beter dan baseline (laatste bekende dag herhalen) bij een weekritme; alleen als voorstel', () => {
  const from=Date.parse('2026-09-01T00:00:00Z'),r=E.backtest({history:mkHist(from,70,shape),startAt:from+14*DAY,endAt:from+70*DAY});
  assert.equal(r.status,'ok');assert.ok(r.folds>=30);assert.ok(r.maeModel<r.maeBaseline);assert.equal(r.verdict,'model_better_than_baseline');assert.match(r.proposal,/niet automatisch/);
});
test('backtest: geen bewezen verbetering als het model niet beter is dan de baseline', () => {
  const flat=t=>0.2,from=Date.parse('2026-09-01T00:00:00Z'),r=E.backtest({history:mkHist(from,50,flat),startAt:from+14*DAY,endAt:from+50*DAY});
  assert.equal(r.verdict,'no_proven_improvement');assert.match(r.proposal,/Geen voorstel/);
});
