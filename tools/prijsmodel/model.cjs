'use strict';
// Prijsmodel (v1, alleen rekenen): schat per dag of stroom duurder of goedkoper wordt dan het recente gemiddelde.
// Doel is een indicatie van het NIVEAU 1 tot 4 dagen vooruit, geen exact bedrag: gasprijs en storingen zijn niet te voorspellen.
// Invoer per dag: { day: 'JJJJ-MM-DD', avg: gemiddelde dagprijs in €/kWh of null, wind: m/s, cloud: 0-100, temp: °C }.
// Gebruik de terugtest (walkForward) om te zien of het model de eenvoudige alternatieven echt verslaat, vóór je het vertrouwt.

const TRAIL_DAYS = 14;
const MIN_TRAIL = 7;
const REL_MIN = -0.9, REL_MAX = 1.5;
const CLASS_BAND = 0.1; // minstens 10% onder/boven het recente gemiddelde telt als goedkoper/duurder (zoals de kaart)

const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const mid = key => new Date(key + 'T12:00:00Z');
const addDays = (key, n) => { const d = mid(key); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diffDays = (a, b) => Math.round((mid(a) - mid(b)) / 86400000);
const weekday = key => mid(key).getUTCDay(); // 0 = zondag, 6 = zaterdag
const month = key => mid(key).getUTCMonth() + 1;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const classOf = rel => (rel >= CLASS_BAND ? 'pricier' : rel <= -CLASS_BAND ? 'cheaper' : 'average');

function indexDays(days) {
  const by = new Map();
  for (const d of Array.isArray(days) ? days : []) if (d && /^\d{4}-\d{2}-\d{2}$/.test(d.day)) by.set(d.day, { day: d.day, avg: num(d.avg), wind: num(d.wind), cloud: num(d.cloud), temp: num(d.temp) });
  return by;
}

// Gemiddelde van de bekende dagprijzen in de TRAIL_DAYS dagen tot en met origin; null bij te weinig dagen.
function trailingMean(by, origin) {
  let s = 0, n = 0;
  for (let i = 0; i < TRAIL_DAYS; i++) { const d = by.get(addDays(origin, -i)); if (d && d.avg !== null && d.avg > 0) { s += d.avg; n++; } }
  return n >= MIN_TRAIL ? s / n : null;
}

// Kenmerken van een dag (weer en kalender). Ontbrekend weer wordt een neutrale waarde, zodat een dag niet wegvalt.
function features(d) {
  const wind = d.wind === null ? 5 : d.wind, cloud = d.cloud === null ? 60 : d.cloud, temp = d.temp === null ? 10 : d.temp;
  const wd = weekday(d.day), season = (month(d.day) - 1) / 12 * 2 * Math.PI;
  return [1, wind / 10, (wind / 10) ** 2, cloud / 100, temp / 20, wd === 6 ? 1 : 0, wd === 0 ? 1 : 0, Math.cos(season), Math.sin(season)];
}

// Ridge-regressie via de normaalvergelijking; het intercept (kolom 0) wordt niet afgestraft.
function fitRidge(X, y, lambda) {
  const p = X[0].length, A = Array.from({ length: p }, () => new Array(p + 1).fill(0));
  for (let r = 0; r < X.length; r++) for (let i = 0; i < p; i++) { for (let j = 0; j < p; j++) A[i][j] += X[r][i] * X[r][j]; A[i][p] += X[r][i] * y[r]; }
  for (let i = 1; i < p; i++) A[i][i] += lambda;
  for (let c = 0; c < p; c++) {
    let piv = c; for (let r = c + 1; r < p; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return null;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < p; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k <= p; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((row, i) => row[p] / row[i]);
}
const dot = (w, x) => w.reduce((s, v, i) => s + v * x[i], 0);

// Trainingsvoorbeelden voor een horizon h: dag D met bekende prijs; doel = D t.o.v. het gemiddelde dat op D-h bekend was. Alleen D <= lastKnown.
function samples(by, h, lastKnown) {
  const X = [], y = [];
  for (const d of by.values()) {
    if (d.avg === null || d.avg <= 0 || d.day > lastKnown) continue;
    const trail = trailingMean(by, addDays(d.day, -h));
    if (trail === null) continue;
    X.push(features(d)); y.push(clamp(d.avg / trail - 1, REL_MIN, REL_MAX));
  }
  return { X, y };
}
function train(by, h, lastKnown, opts) {
  const { X, y } = samples(by, h, lastKnown);
  if (X.length < (opts.trainMin ?? 45)) return null;
  const w = fitRidge(X, y, opts.lambda ?? 1);
  return w ? { w, n: X.length } : null;
}

// Terugtest: voor elke dag alleen trainen met wat op het voorspelmoment bekend was (geen vooruitkijken).
// Let op: met werkelijk gemeten weer als invoer is de uitkomst een bovengrens; echte weersvoorspellingen zijn minder nauwkeurig.
function walkForward(days, opts = {}) {
  const by = indexDays(days), h = opts.horizon ?? 3, rows = [];
  let indication = null;
  try { indication = require('../../src/engines/quarter-engine.cjs').ehWxIndication; } catch (e) { indication = null; }
  for (const d of [...by.values()].sort((a, b) => (a.day < b.day ? -1 : 1))) {
    if (d.avg === null || d.avg <= 0) continue;
    const origin = addDays(d.day, -h), trail = trailingMean(by, origin);
    if (trail === null) continue;
    const m = train(by, h, origin, opts);
    if (!m) continue;
    const wk = by.get(addDays(d.day, -7));
    const row = {
      day: d.day, actual: clamp(d.avg / trail - 1, REL_MIN, REL_MAX), model: clamp(dot(m.w, features(d)), REL_MIN, REL_MAX), trail: 0,
      weekAgo: wk && wk.avg > 0 ? clamp(wk.avg / trail - 1, REL_MIN, REL_MAX) : null,
    };
    if (indication) { const r = indication({ wind: d.wind, cloud: d.cloud, temp: d.temp }, month(d.day)); row.rule = r.level === 'cheaper' ? -CLASS_BAND : r.level === 'pricier' ? CLASS_BAND : 0; }
    rows.push(row);
  }
  const summary = {};
  for (const k of ['model', 'trail', 'weekAgo', 'rule']) {
    const r = rows.filter(x => x[k] !== undefined && x[k] !== null);
    if (!r.length) continue;
    const signals = r.filter(x => classOf(x[k]) !== 'average');
    summary[k] = {
      n: r.length, mae: r.reduce((s, x) => s + Math.abs(x[k] - x.actual), 0) / r.length,
      signals: signals.length, hits: signals.filter(x => classOf(x[k]) === classOf(x.actual)).length,
      wrongWay: signals.filter(x => classOf(x.actual) !== 'average' && classOf(x.actual) !== classOf(x[k])).length,
    };
  }
  const beats = !!(summary.model && ['trail', 'weekAgo'].every(k => !summary[k] || summary.model.mae < summary[k].mae));
  return { horizon: h, rows, summary, beatsBaselines: beats };
}

// Voorspelling voor toekomstige dagen. history: dagen met prijzen (laatste bekende dag is vandaag of eerder);
// weather: [{day, wind, cloud, temp}] uit de weersvoorspelling. maxHorizon: verder vooruit dan dit voorspellen we niet.
function predict(history, weather, opts = {}) {
  const by = indexDays(history), maxH = opts.maxHorizon ?? 4;
  const known = [...by.values()].filter(d => d.avg !== null && d.avg > 0).map(d => d.day).sort();
  if (!known.length) return [];
  const lastKnown = known[known.length - 1], trail = trailingMean(by, lastKnown);
  if (trail === null) return [];
  const out = [];
  for (const f of indexDays(weather).values()) {
    const h = diffDays(f.day, lastKnown);
    if (h < 1 || h > maxH) continue;
    const m = train(by, h, lastKnown, opts);
    if (!m) continue;
    const rel = clamp(dot(m.w, features(f)), REL_MIN, REL_MAX);
    out.push({ day: f.day, horizon: h, rel, level: classOf(rel), price: trail * (1 + rel), trainDays: m.n });
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : 1));
}

// Lokale uurstarts (UTC-ISO) van een kalenderdag in een tijdzone; goed voor zomer-/wintertijd (23 of 25 uur).
function hourStarts(dayKey, tz) {
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: tz || 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' });
  const out = [], base = Date.parse(dayKey + 'T00:00:00Z') - 3 * 3600000;
  for (let i = 0; i < 30; i++) { const t = base + i * 3600000; if (fmt.format(new Date(t)) === dayKey) out.push(new Date(t).toISOString()); }
  return out;
}

// Gegevens voor een Home Assistant-sensor die de kaart al leest (`prijsvoorspelling: sensor.naam`): lijst in attribuut `forecast`, €/kWh.
// Per dag staat overal het voorspelde daggemiddelde; de kaart vergelijkt alleen dagen onderling.
function sensorPayload(rows, opts = {}) {
  const forecast = [];
  for (const r of rows) for (const start of hourStarts(r.day, opts.timeZone)) forecast.push({ start, price: Math.round(r.price * 10000) / 10000 });
  return {
    state: rows.length ? 'ok' : 'geen_voorspelling',
    attributes: {
      unit_of_measurement: '€/kWh', friendly_name: 'Prijsindicatie (model)', forecast,
      indicatie: 'Schatting van het dagniveau, geen marktprijs; per dag een vlak daggemiddelde.',
      dagen: rows.map(r => ({ day: r.day, level: r.level, rel: Math.round(r.rel * 1000) / 1000, horizon: r.horizon })),
    },
  };
}

module.exports = { TRAIL_DAYS, CLASS_BAND, indexDays, trailingMean, features, fitRidge, walkForward, predict, hourStarts, sensorPayload, classOf, addDays };
