'use strict';
// Vergelijking met vorig jaar: uur-voor-uur, alleen waar beide periodes bekend zijn; geen vulling; weekdag-uitlijning; praktijkruimte gescheiden; water niet geïmporteerd.
const test=require('node:test');
const assert=require('node:assert/strict');
const Y=require('../agent/beta/year-comparison.cjs');
const {zonedToUtc}=require('../agent/energy/time.cjs');
const H=3600e3;
const NOW=Date.parse('2026-12-21T10:30:00+01:00');            // maandag 21 dec 2026, 10:30 lokaal
const T0=zonedToUtc(2025,11,1,0,0),T1=Math.floor(NOW/H)*H;
// Cumulatieve reeks met per uur fn(t) als verbruik; holes = functie die uren overslaat (gat in de statistiek).
function series(fn,{from=T0,to=T1,hole=()=>false}={}){let s=1000;const out=[];for(let t=from-H;t<to;t+=H){if(t>=from)s+=fn(t);if(!hole(t))out.push({t,sum:s});}return out;}
const map=(fn,o)=>Y.hourlyChanges([series(fn,o)]);

test('hourlyChanges: een uur zonder vorig uur of met dalende teller is onbekend (nooit 0)', () => {
  const m=Y.hourlyChanges([[{t:0,sum:5},{t:H,sum:7},{t:3*H,sum:9},{t:4*H,sum:8.5}]]);
  assert.equal(m.get(H),2);assert.equal(m.has(3*H),false,'gat ervoor');assert.equal(m.has(4*H),false,'dalende teller');assert.equal(m.has(0),false);
  const two=Y.hourlyChanges([[{t:0,sum:1},{t:H,sum:2}],[{t:0,sum:10},{t:H,sum:13}]]);assert.equal(two.get(H),4,'tarief 1 + tarief 2');
  assert.equal(Y.hourlyChanges([[{t:0,sum:1},{t:H,sum:2}],[{t:H,sum:5}]]).size,0,'één van de reeksen mist het vorige uur');
});
test('zelfde verbruik als vorig jaar geeft verschil 0; jaar tot nu is onvoldoende omdat 2025 pas in november begint', () => {
  const r=Y.compareYears({now:NOW,channels:{gasM3:map(()=>0.5)}});const g=r.channels.gasM3;
  assert.deepEqual(g.periods.map(p=>p.status),['ok','ok','ok','insufficient']);
  for(const p of g.periods.filter(x=>x.status==='ok')){assert.equal(p.diffValue,0);assert.equal(p.diffPct,0);}
  assert.equal(g.periods[0].elapsedHours,10,'vandaag: 10 volle uren');
});
test('verschil in eenheid én procent; vorig jaar lager = positief verschil', () => {
  const lastYear=t=>t<zonedToUtc(2026,1,1,0,0)?1:2;         // vorig jaar 1 per uur, dit jaar 2 per uur
  const r=Y.compareYears({now:NOW,channels:{gridImportKwh:map(lastYear)}}),mo=r.channels.gridImportKwh.periods.find(p=>p.period==='month');
  assert.equal(mo.status,'ok');assert.equal(mo.diffPct,100);assert.equal(mo.diffValue,mo.previousValue);assert.equal(r.channels.gridImportKwh.unit,'kWh');
});
test('een gat in de huidige periode wordt niet tegen een volle periode vergeleken: alleen overlappende uren, en onder 80% is er geen vergelijking', () => {
  const gapStart=zonedToUtc(2026,12,2,0,0),gapEnd=zonedToUtc(2026,12,16,0,0),hole=t=>t>=gapStart&&t<gapEnd;
  const r=Y.compareYears({now:NOW,channels:{gasM3:map(()=>0.5,{hole})}});
  const mo=r.channels.gasM3.periods.find(p=>p.period==='month'),yr=r.channels.gasM3.periods.find(p=>p.period==='year'),to=r.channels.gasM3.periods[0];
  assert.equal(mo.status,'insufficient');assert.match(mo.reason,/slechts \d+% van de uren/);assert.equal(mo.diffValue,undefined,'geen schijnverschil');
  assert.equal(yr.status,'insufficient','vorig jaar bestaat niet voor januari t/m november');
  assert.equal(to.status,'ok','vandaag is wel vergelijkbaar');
});
test('vandaag en week zijn op weekdag uitgelijnd (364 dagen terug), maand op kalenderdatum', () => {
  const a=Y.previousHour(zonedToUtc(2026,12,21,10,0),'weekday'),b=Y.previousHour(zonedToUtc(2026,12,21,10,0),'calendar');
  assert.equal(a,zonedToUtc(2025,12,22,10,0));assert.equal(b,zonedToUtc(2025,12,21,10,0));
  assert.equal(new Date(a).getUTCDay(),new Date(zonedToUtc(2026,12,21,10,0)).getUTCDay(),'zelfde weekdag');
  assert.equal(Y.previousHour(zonedToUtc(2028,2,29,10,0),'calendar'),null,'29 februari heeft geen tegenhanger');
});
test('weer: gecorrigeerd alleen als ook vorig jaar temperatuur bekend is; anders expliciet onvoldoende', () => {
  const gas=map(t=>t<zonedToUtc(2026,1,1,0,0)?0.5:0.7);
  const none=Y.compareYears({now:NOW,channels:{gasM3:gas},temperature:new Map()});
  assert.equal(none.channels.gasM3.periods[2].weather.status,'insufficient');assert.match(none.channels.gasM3.periods[2].weather.reason,/vorig jaar/);
  const temp=new Map();for(let t=T0;t<T1;t+=H)temp.set(t,t<zonedToUtc(2026,1,1,0,0)?4:2);   // dit jaar kouder
  const w=Y.compareYears({now:NOW,channels:{gasM3:gas},temperature:temp}).channels.gasM3.periods[2].weather;
  assert.equal(w.status,'ok');assert.ok(w.degreeDaysCurrent>w.degreeDaysPrevious);assert.ok(w.adjustedDiffPct<40,'deels verklaard door de kou');
});
test('praktijkruimte blijft een apart kanaal, water is niet geïmporteerd, ontbrekend kanaal is niet beschikbaar', () => {
  const r=Y.compareYears({now:NOW,channels:{practiceImportKwh:map(()=>0.2),gridImportKwh:map(()=>0.4)}});
  assert.ok(r.channels.practiceImportKwh.available);assert.equal(r.channels.gasM3.available,false);assert.equal(r.water.status,'not_imported');
  const mo=p=>p.periods.find(x=>x.period==='month');assert.notEqual(mo(r.channels.practiceImportKwh).currentValue,mo(r.channels.gridImportKwh).currentValue);
  assert.equal(Object.keys(r.channels).includes('totalKwh'),false);
});
test('advies: alleen bij voldoende uren, groot procentueel én absoluut verschil; nooit een automatische actie', () => {
  const hi=t=>t<zonedToUtc(2026,1,1,0,0)?0.5:0.9,r=Y.compareYears({now:NOW,channels:{gasM3:map(hi),gridImportKwh:map(()=>0.4),practiceImportKwh:map(t=>t<zonedToUtc(2026,1,1,0,0)?0.001:0.002)}});
  const notes=Y.yearAdvice(r);assert.ok(notes.some(n=>n.channel==='gasM3'&&n.period==='month'&&/Gas deze maand: \+/.test(n.text)&&/Niet gecorrigeerd voor de buitentemperatuur/.test(n.text)));
  assert.ok(notes.every(n=>n.automaticAction===false));assert.ok(!notes.some(n=>n.channel==='gridImportKwh'),'geen verschil, geen advies');
  assert.ok(!notes.some(n=>n.channel==='practiceImportKwh'),'+100% maar absoluut verwaarloosbaar');
  assert.ok(!notes.some(n=>n.period==='today'),'vandaag: minder dan 24 vergeleken uren');
  assert.deepEqual(Y.yearAdvice(Y.compareYears({now:NOW,channels:{}})),[]);
});

// ---- Lezer (alleen lezen): historie + live samengevoegd, ontbrekende statistiek zichtbaar, geen schrijfacties
const {readYearComparison,DEFAULT_SOURCES}=require('../agent/beta/year-statistics.cjs');
function fakeSocket(data,{ids}={}){
  const calls=[];
  return {calls,async request(type,p){calls.push(type);
    if(type==='recorder/list_statistic_ids')return (ids||Object.keys(data)).map(statistic_id=>({statistic_id}));
    if(type==='recorder/statistics_during_period'){const id=p.statistic_ids[0],k=p.types[0];return {[id]:(data[id]||[]).map(r=>({start:r.t,[k]:r.sum??r.mean}))};}
    throw Error('niet toegestaan: '+type);}};
}
test('lezer: voegt historie en live per kanaal samen, vergelijkt, en gebruikt alleen leesopdrachten', async () => {
  const split=zonedToUtc(2026,12,16,0,0),H1=series(()=>0.5,{from:T0,to:zonedToUtc(2026,12,2,0,0)}),L1=series(()=>0.5,{from:split,to:T1});
  const data={'energiehuis:gas':H1,'sensor.gas_meter_gas':L1};
  const sock=fakeSocket(data);const r=await readYearComparison({socket:sock,now:NOW});
  assert.ok(sock.calls.every(c=>['recorder/list_statistic_ids','recorder/statistics_during_period'].includes(c)));
  const gas=r.comparison.channels.gasM3;assert.ok(gas.available);assert.equal(gas.periods[0].status,'ok');
  const mo=gas.periods.find(p=>p.period==='month');assert.equal(mo.status,'insufficient','gat tussen 1 en 16 dec');
  assert.equal(r.inventory.find(i=>i.channel==='gasM3').history,true);assert.equal(r.comparison.channels.practiceImportKwh.available,false);assert.deepEqual(r.errors,[]);
});
test('lezer: ontbrekende statistiek wordt gemeld in plaats van vervangen', async () => {
  const r=await readYearComparison({socket:fakeSocket({},{ids:['sensor.gas_meter_gas']}),now:NOW});
  const inv=r.inventory.find(i=>i.channel==='gasM3');assert.equal(inv.history,false);assert.match(inv.reason,/geen statistiek energiehuis:gas/);assert.equal(r.comparison.channels.gasM3.available,false);
  assert.deepEqual(Object.keys(DEFAULT_SOURCES).sort(),['gasM3','gridExportKwh','gridImportKwh','practiceImportKwh']);
});
