// Uitsluitend synthetische fixtures. Geen HA, geen netwerk.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const F=require('../agent/predictive/price-forecast.cjs');
const {localParts}=require('../agent/energy/time.cjs');
const H=3600e3,DAY=24*H,Q=900000;
const T0=Date.parse('2026-11-02T00:00:00Z');                      // maandag
// Patroon: werkdag duur in de avond, weekend goedkoper; deterministisch.
const shape=(t)=>{const l=localParts(t),off=F.dayType(t)==='offday';return (off?0.12:0.18)+(l.hour>=17&&l.hour<=20?0.08:0)+(l.hour>=11&&l.hour<=14?-0.05:0);};
const hist=(from,days,fn=shape)=>Array.from({length:days*24},(_,i)=>({t:from+i*H,p:fn(from+i*H)}));
const quarterSlots=(start,hours,price)=>Array.from({length:hours*4},(_,i)=>({start:start+i*Q,durationMinutes:15,priceEurKwh:typeof price==='function'?price(start+i*Q):price}));

test('kwartierprijzen worden tot uurgemiddelden; een onvolledig uur ontbreekt', () => {
  const s=quarterSlots(T0,2,t=>0.1+((t-T0)/Q)*0.01).filter((_,i)=>i!==5);       // uur 2 mist een kwartier
  const h=F.hourly(s);
  assert.equal(h.length,1);assert.equal(h[0].t,T0);assert.ok(Math.abs(h[0].p-(0.1+0.015))<1e-9);
});
test('negatieve en nulprijzen blijven bestaan in de uurprijs', () => {
  const h=F.hourly([{start:T0,durationMinutes:60,priceEurKwh:-0.02},{start:T0+H,durationMinutes:60,priceEurKwh:0}]);
  assert.deepEqual(h.map(x=>x.p),[-0.02,0]);
});
test('zomer- en wintertijd: lokale uren blijven kloppen op een 23- en 25-uursdag', () => {
  const count=(day)=>{const s=Date.parse(day+'T00:00:00Z')-2*H,hours=new Set();for(let t=s;t<s+30*H;t+=H){const l=localParts(t);if(`${l.year}-${String(l.month).padStart(2,'0')}-${String(l.day).padStart(2,'0')}`===day)hours.add(t);}return hours.size;};
  assert.equal(count('2026-03-29'),23);assert.equal(count('2026-10-25'),25);assert.equal(count('2026-12-19'),24);
  const slots=quarterSlots(Date.parse('2026-10-24T22:00:00Z'),25,0.2);assert.equal(F.hourly(slots).length,25);
});
test('dagtype: weekend en Nederlandse feestdagen', () => {
  assert.equal(F.dayType(Date.parse('2026-12-21T12:00:00Z')),'weekday');
  assert.equal(F.dayType(Date.parse('2026-12-19T12:00:00Z')),'offday');
  for(const d of ['2026-12-25','2026-12-26','2026-04-06','2026-04-27','2026-05-14','2026-05-25','2026-01-01'])assert.equal(F.dayType(Date.parse(d+'T12:00:00Z')),'offday',d);
  assert.equal(F.dayType(Date.parse('2026-05-05T12:00:00Z')),'weekday','Bevrijdingsdag is geen algemene vrije dag');
  assert.equal(F.easter(2026),Date.UTC(2026,3,5));
  assert.ok(F.holidays(2027).has('2027-04-27'));assert.ok(F.holidays(2025).has('2025-04-26'),'Koningsdag op zondag: 26 april');
});
test('te weinig historie: geen verwachting, wel de bekende prijzen', () => {
  const now=T0+3*DAY,known=quarterSlots(now,6,0.2);
  const r=F.forecast({known,history:hist(T0,3),now});
  assert.equal(r.status,'known_only');assert.equal(r.hours.filter(h=>h.kind==='forecast').length,0);assert.equal(r.horizonHours,0);assert.ok(r.hours.length>=5);
  const none=F.forecast({known:[],history:[],now});assert.equal(none.status,'uncertain');assert.deepEqual(none.hours,[]);
});
test('bekende prijzen hebben voorrang en worden nooit overschreven; verwachting begint na de bekende prijzen', () => {
  const now=T0+20*DAY,known=quarterSlots(now,10,0.77);
  const r=F.forecast({known,history:hist(T0,20),now});
  assert.equal(r.status,'ok');
  for(const h of r.hours.filter(h=>h.start<now+10*H))assert.equal(h.kind,'known');assert.ok(r.hours.filter(h=>h.start<now+10*H).every(h=>h.price===0.77&&h.low===h.high));
  const fc=r.hours.filter(h=>h.kind==='forecast');assert.ok(fc.length>0);assert.ok(fc.every(h=>h.start>=now+10*H&&h.low<=h.price&&h.price<=h.high));
});
test('verwachting gebruikt alleen historie van vóór het beslismoment', () => {
  const now=T0+20*DAY,base=hist(T0,20);
  const poisoned=[...base,...hist(now,10,()=>9.99)];
  const a=F.forecast({known:[],history:base,now}),b=F.forecast({known:[],history:poisoned,now});
  assert.deepEqual(a.hours.map(h=>h.price),b.hours.map(h=>h.price));
});
test('weekend- en feestdagprofiel verschilt van werkdagprofiel', () => {
  const now=Date.parse('2026-12-23T12:00:00Z'),r=F.forecast({known:[],history:hist(now-27*DAY,27),now});
  const at=(iso)=>r.hours.find(h=>h.start===Date.parse(iso));
  const fri=at('2026-12-25T10:00:00Z'),thu=at('2026-12-24T10:00:00Z');       // Eerste Kerstdag is een vrijdag
  assert.ok(fri&&thu);assert.ok(fri.price<thu.price-0.04);assert.match(fri.basis,/weekend\/feestdag/);
});
test('horizon: zonder aangetoonde weerinvloed maximaal 48 uur, kort bij weinig historie', () => {
  const now=T0+28*DAY;
  assert.equal(F.forecast({known:[],history:hist(T0,28),now}).horizonHours,48);
  assert.equal(F.horizonHours({ok:true,days:10},true),48);assert.equal(F.horizonHours({ok:true,days:30},true),120);assert.equal(F.horizonHours({ok:false},true),0);
  const hrs=F.forecast({known:[],history:hist(T0,28),now}).hours;assert.ok(hrs.at(-1).start<now+48*H);
});
test('onbetrouwbare of onbewezen weersverwachting wordt niet gebruikt en benoemd', () => {
  const now=T0+28*DAY,wind=Object.fromEntries(Array.from({length:60},(_,i)=>[Math.ceil(now/H)*H+i*H,5]));
  const a=F.forecast({known:[],history:hist(T0,28),now,drivers:{wind,reliable:false},driverHistory:[]});
  assert.ok(a.notes.some(n=>/niet betrouwbaar/.test(n)));assert.equal(a.sensitivity,null);
  const b=F.forecast({known:[],history:hist(T0,28),now,drivers:{wind,reliable:true},driverHistory:[]});
  assert.ok(b.notes.some(n=>/niet aangetoond/.test(n)));assert.ok(b.hours.every(h=>h.driverAdjustment===0||h.driverAdjustment===undefined));
});
test('aangetoonde windgevoeligheid verlaagt de verwachte prijs bij veel wind, en verlengt de horizon', () => {
  const now=T0+30*DAY,wind=t=>5+((t/H)%7);                      // deterministisch, wisselend
  const priced=t=>shape(t)-0.01*(wind(t)-8);
  const history=hist(T0,30,priced),pairs=history.map(r=>({t:r.t,p:r.p,driver:wind(r.t)}));
  const t0=Math.ceil(now/H)*H,windHigh=Object.fromEntries(Array.from({length:100},(_,i)=>[t0+i*H,13])),windLow=Object.fromEntries(Array.from({length:100},(_,i)=>[t0+i*H,3]));
  const hi=F.forecast({known:[],history,now,drivers:{wind:windHigh},driverHistory:pairs}),lo=F.forecast({known:[],history,now,drivers:{wind:windLow},driverHistory:pairs});
  assert.ok(hi.sensitivity&&hi.sensitivity.slope<0);assert.ok(hi.horizonHours>48);
  assert.ok(hi.hours[5].price<lo.hours[5].price);
  assert.ok(F.fitSensitivity(pairs.slice(0,50),F.buildProfile(history,now))===null,'te weinig gekoppelde uren');
});
test('de bandbreedte groeit met de afstand in de tijd', () => {
  const now=T0+28*DAY,r=F.forecast({known:[],history:hist(T0,28,t=>shape(t)+((t/H)%5)*0.01),now,config:{maxHorizonHours:120}});
  const near=r.hours[0],far=r.hours.at(-1);assert.ok((far.high-far.low)/1>=(near.high-near.low)*0.99);
});
test('geen netwerk, bestands- of servicecalls in de modules', () => {
  for(const f of ['price-forecast','charging-advisor','forecast-evaluation'])assert.doesNotMatch(fs.readFileSync(`${__dirname}/../agent/predictive/${f}.cjs`,'utf8'),/require\((['"])(node:)?(fs|http|https|net|child_process)\1\)|callService|call_service|fetch\(/);
});
