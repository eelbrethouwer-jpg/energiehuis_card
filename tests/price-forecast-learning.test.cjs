'use strict';
// Dagfouten meten en een niveaucorrectie uit historie leren (cockpitopdracht 13). Alle prijzen zijn gesimuleerd.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const F=require('../agent/predictive/price-forecast.cjs');
const E=require('../agent/predictive/forecast-evaluation.cjs');
const {BetaPredictive}=require('../agent/beta/beta-predictive.cjs');
const {localParts}=require('../agent/energy/time.cjs');
const H=F.HOUR,DAY=24*H,NOW=Date.parse('2026-11-30T12:00:00Z'),FROM=NOW-70*DAY;
const hist=fn=>Array.from({length:70*24},(_,i)=>({t:FROM+i*H,p:fn(FROM+i*H,i/24)}));
const shape=t=>0.2+(localParts(t).hour>=17&&localParts(t).hour<=20?0.08:0);
const rising=hist((t,d)=>shape(t)+0.002*d);                       // gestaag stijgend niveau: de mediaan loopt achter

test('dagfouten per lokale dag; een aanhoudende afwijking levert een begrensde correctie', () => {
  const r=E.learnFromHistory({history:rising,now:NOW});
  assert.equal(r.status,'ok');assert.equal(r.applied,true);assert.ok(r.correctionEurKwh>0.02&&r.correctionEurKwh<=0.05);
  assert.ok(r.correctedMaeEurKwh<r.maeEurKwh);assert.ok(r.daily.every(d=>d.maeEurKwh>0&&d.biasEurKwh>0));
  assert.equal(new Set(r.daily.map(d=>d.day)).size,r.daily.length);assert.ok(r.daily.at(-1).day<'2026-11-30');
  assert.equal(E.learnFromHistory({history:rising,now:NOW,maxCorrection:0.01}).correctionEurKwh,0.01);
});
test('geen toekomstinformatie: latere prijzen veranderen eerdere dagen niet', () => {
  const cut=NOW-10*DAY,poisoned=rising.map(r=>r.t>=cut?{...r,p:9}:r);
  const a=E.learnFromHistory({history:rising,now:NOW}),b=E.learnFromHistory({history:poisoned,now:NOW});
  const before=x=>x.daily.filter(d=>d.start+DAY<=cut);
  assert.ok(before(a).length>20);assert.deepEqual(before(a),before(b));
});
test('geen correctie zonder verbetering, zonder genoeg dagen of met oude gegevens', () => {
  const flat=E.learnFromHistory({history:hist(shape),now:NOW});
  assert.equal(flat.applied,false);assert.equal(flat.correctionEurKwh,0);
  const short=E.learnFromHistory({history:rising.slice(-20*24),now:NOW});
  assert.equal(short.status,'insufficient_data');assert.equal(short.correctionEurKwh,0);
  const old=E.learnFromHistory({history:rising,now:NOW+20*DAY});
  assert.equal(old.status,'stale');assert.equal(old.correctionEurKwh,0);
  assert.equal(E.learnFromHistory({history:[],now:NOW}).daily.length,0);
});
test('ontbrekende uren: een onvolledige dag wordt niet gemeten', () => {
  const gap=Date.parse('2026-11-20T00:00:00Z'),r=E.learnFromHistory({history:rising.filter(x=>x.t<gap||x.t>=gap+12*H),now:NOW});
  assert.ok(!r.daily.some(d=>d.day==='2026-11-20'));assert.ok(r.daily.some(d=>d.day==='2026-11-21'));
});
test('de correctie verschuift alleen de verwachting, nooit bekende prijzen', () => {
  const known=[{start:NOW,durationMinutes:60,priceEurKwh:0.3}],a=F.forecast({known,history:rising,now:NOW}),b=F.forecast({known,history:rising,now:NOW,correction:0.02});
  assert.deepEqual(b.hours.filter(h=>h.kind==='known'),a.hours.filter(h=>h.kind==='known'));
  const fa=a.hours.find(h=>h.kind==='forecast'),fb=b.hours.find(h=>h.kind==='forecast');
  for(const k of ['price','low','high'])assert.ok(Math.abs(fb[k]-fa[k]-0.02)<1e-9);
  assert.match(b.explanation,/geleerde correctie/);assert.doesNotMatch(a.explanation,/geleerde correctie/);
});
test('de Beta toont de dagfouten en gebruikt de correctie in de verwachting', () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eh-leren-'));
  try{
    const history={data:{hours:{},months:{}},hourly:(_,from,to)=>rising.filter(r=>r.t>=from&&r.t<to).map(r=>({t:r.t,value:r.p}))};
    const beta=new BetaPredictive({dir,config:{entities:{price:'sensor.prijs'}},history,clock:()=>NOW});
    const out=beta.tick({});
    assert.equal(out.learning.prices.applied,true);assert.equal(out.learning.prices.daily.length,14);
    assert.ok(out.learning.prices.daily[0].day>out.learning.prices.daily[1].day);
    assert.match(out.snapshot.prices.explanation,/geleerde correctie/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
