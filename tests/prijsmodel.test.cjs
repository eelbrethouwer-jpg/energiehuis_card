'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../tools/prijsmodel/model.cjs');
const qe = require('../src/engines/quarter-engine.cjs');

// Nepdata (gesimuleerd): prijs hangt af van wind, zon, weekend en een langzaam wandelend niveau (zoals gasprijs).
function synth(n, seed = 7, start = '2026-01-01') {
  let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const days = []; let level = 0.2;
  for (let i = 0; i < n; i++) {
    const day = m.addDays(start, i), wd = new Date(day + 'T12:00:00Z').getUTCDay();
    level = Math.max(0.1, level + (rnd() - 0.5) * 0.01);
    const wind = 2 + rnd() * 10, cloud = rnd() * 100, temp = 5 + rnd() * 10;
    const rel = 0.35 - 0.06 * wind - 0.002 * (100 - cloud) * 0.3 + (wd === 0 || wd === 6 ? -0.12 : 0) + (rnd() - 0.5) * 0.06;
    days.push({ day, avg: Math.max(0.02, level * (1 + rel)), wind, cloud, temp });
  }
  return days;
}

test('ridge vindt een bekend verband terug', () => {
  const X = [], y = [];
  for (let i = 0; i < 50; i++) { const a = i / 10, b = (i % 7) / 3; X.push([1, a, b]); y.push(2 + 3 * a - 1.5 * b); }
  const w = m.fitRidge(X, y, 1e-9);
  assert.ok(Math.abs(w[0] - 2) < 1e-3 && Math.abs(w[1] - 3) < 1e-3 && Math.abs(w[2] + 1.5) < 1e-3);
});

test('terugtest: model verslaat gemiddelde en "zelfde dag vorige week" op nepdata met een echt verband', () => {
  const r = m.walkForward(synth(240), { horizon: 3 });
  assert.ok(r.rows.length > 100);
  assert.ok(r.summary.model.mae < r.summary.trail.mae, 'beter dan het recente gemiddelde');
  assert.ok(r.summary.model.mae < r.summary.weekAgo.mae, 'beter dan vorige week');
  assert.equal(r.beatsBaselines, true);
});

test('terugtest: zonder verband (ruis) is het model niet beter en wordt dat gemeld', () => {
  const days = synth(240).map((d, i) => ({ ...d, avg: 0.2 * (1 + Math.sin(i * 12.9898) * 0.15) }));
  const r = m.walkForward(days, { horizon: 3 });
  assert.equal(r.beatsBaselines, false);
});

test('geen vooruitkijken: prijzen na het voorspelmoment veranderen de voorspelling niet', () => {
  const days = synth(200), D = days[150].day, h = 3;
  const a = m.walkForward(days, { horizon: h }).rows.find(x => x.day === D);
  const bad = days.map((d, i) => (i > 150 - h ? { ...d, avg: d.avg * 10 } : d));
  const b = m.walkForward(bad, { horizon: h }).rows.find(x => x.day === D);
  assert.equal(a.model, b.model);
  assert.notEqual(a.actual, b.actual);
});

test('voorspelling: alleen 1 tot 4 dagen vooruit, met niveau en prijs', () => {
  const hist = synth(120), last = hist[hist.length - 1].day;
  const weather = [1, 2, 3, 4, 5, 6].map(i => ({ day: m.addDays(last, i), wind: 3 + i, cloud: 50, temp: 8 }));
  const rows = m.predict(hist, weather);
  assert.deepEqual(rows.map(r => r.horizon), [1, 2, 3, 4]);
  assert.ok(rows.every(r => r.price > 0 && ['cheaper', 'average', 'pricier'].includes(r.level)));
  assert.ok(rows[3].rel < rows[0].rel, 'meer wind: goedkoper');
});

test('te weinig geschiedenis: geen voorspelling in plaats van een gok', () => {
  const hist = synth(20);
  assert.deepEqual(m.predict(hist, [{ day: m.addDays(hist[19].day, 1), wind: 5, cloud: 50, temp: 8 }]), []);
});

test('uurstarts: 24 uur, 23 bij zomertijd, 25 bij wintertijd (Europe/Amsterdam)', () => {
  assert.equal(m.hourStarts('2026-06-10').length, 24);
  assert.equal(m.hourStarts('2026-03-29').length, 23);
  assert.equal(m.hourStarts('2026-10-25').length, 25);
});

// De kaart groepeert op de tijdzone van de browser; de uurstarts van het model zijn Europese kalenderdagen. Daarom alleen in Europe/Amsterdam.
const AMS = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Amsterdam';
test('sensorgegevens worden door de bestaande kaartlogica als complete voorspelde dagen gelezen', { skip: !AMS && 'draait alleen met TZ=Europe/Amsterdam' }, () => {
  const rows = [{ day: '2026-12-08', horizon: 2, rel: -0.2, level: 'cheaper', price: 0.16 }, { day: '2026-12-09', horizon: 3, rel: 0.2, level: 'pricier', price: 0.24 }];
  const p = m.sensorPayload(rows);
  assert.equal(p.attributes.unit_of_measurement, '€/kWh');
  const entries = p.attributes.forecast.map(x => ({ t: Date.parse(x.start), p: x.price }));
  const dayKey = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const days = qe.ehQtForecastDays(entries, Date.parse('2026-12-07T12:00:00'), dayKey);
  assert.equal(days.length, 2);
  assert.ok(days.every(d => d.complete));
  assert.equal(days[0].level, 'cheaper');
});
