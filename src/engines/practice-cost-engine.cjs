'use strict';
// Praktijkruimte-kosten per dag, week, maand en jaar: zuivere rekenfuncties, geen Home Assistant, geen DOM, geen opslag.
// Kosten per uur = kWh uit de praktijk-energieteller × dynamische uurprijs. Een uur zonder meting of zonder prijs
// wordt nooit geschat: het telt niet mee in het bedrag en maakt de periode zichtbaar onvolledig.
// Perioden volgen de lokale kalender van het toestel (Europe/Amsterdam); een dag duurt 23, 24 of 25 uur.

const EH_PC_HOUR_MS = 3600000;
const EH_PC_RESET_KWH = 0.001;  // teller omlaag = reset: dat uur telt niet mee
const EH_PC_MAX_HOUR_KWH = 50;  // onmogelijke uurwaarde voor een praktijkruimte: niet meetellen
const EH_PC_KINDS = Object.freeze(['day', 'week', 'month', 'year']);

function ehPcNum(v) {
  if (v === null || v === undefined || v === '' || v === 'unknown' || v === 'unavailable') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// Begin van de periode (lokale tijd) met offset 0 = huidige periode, -1 = vorige, enz.
function ehPcStart(kind, offset, now) {
  const d = new Date(now), o = Number(offset) || 0;
  if (kind === 'day') return new Date(d.getFullYear(), d.getMonth(), d.getDate() + o);
  if (kind === 'week') {
    const back = (d.getDay() + 6) % 7; // maandag = begin van de week
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back + 7 * o);
  }
  if (kind === 'month') return new Date(d.getFullYear(), d.getMonth() + o, 1);
  return new Date(d.getFullYear() + o, 0, 1);
}

// Periode met vakjes: dag → uren, week en maand → dagen, jaar → maanden.
// to = einde van de periode; until = tot waar gegevens kunnen bestaan (laatste volle uur, nooit later dan to).
function ehPcPeriod(kind, offset, now) {
  const k = EH_PC_KINDS.includes(kind) ? kind : 'month';
  const nowMs = new Date(now).getTime();
  const s = ehPcStart(k, offset, nowMs);
  let e;
  if (k === 'day') e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1);
  else if (k === 'week') e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 7);
  else if (k === 'month') e = new Date(s.getFullYear(), s.getMonth() + 1, 1);
  else e = new Date(s.getFullYear() + 1, 0, 1);
  const from = s.getTime(), to = e.getTime();
  const lastFull = Math.floor(nowMs / EH_PC_HOUR_MS) * EH_PC_HOUR_MS;
  const until = Math.max(from, Math.min(to, lastFull));
  const buckets = [];
  if (k === 'day') {
    for (let t = from; t < to; t += EH_PC_HOUR_MS) buckets.push({ t, end: t + EH_PC_HOUR_MS });
  } else if (k === 'week' || k === 'month') {
    for (let d = new Date(s); d.getTime() < to;) {
      const n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
      buckets.push({ t: d.getTime(), end: n.getTime() });
      d = n;
    }
  } else {
    for (let m = 0; m < 12; m++) {
      buckets.push({ t: new Date(s.getFullYear(), m, 1).getTime(), end: new Date(s.getFullYear(), m + 1, 1).getTime() });
    }
  }
  return {
    kind: k, offset: Number(offset) || 0, from, to, until,
    current: nowMs >= from && nowMs < to, future: from > nowMs,
    expectedHours: Math.max(0, Math.round((until - from) / EH_PC_HOUR_MS)),
    buckets
  };
}

// Uurprijzen uit een toestandshistorie (fallback als de prijssensor geen langetermijnstatistiek heeft).
// states: [{t(ms), p(€/kWh)}]. Per uur geldt de prijs die halverwege dat uur actief was; ouder dan 2 uur = onbekend.
function ehPcPricesFromStates(states, fromMs, toMs) {
  const list = (Array.isArray(states) ? states : [])
    .map(x => ({ t: Number(x && x.t), p: ehPcNum(x && x.p) }))
    .filter(x => Number.isFinite(x.t) && x.p !== null)
    .sort((a, b) => a.t - b.t);
  const out = new Map();
  let i = -1;
  for (let t = fromMs; t < toMs; t += EH_PC_HOUR_MS) {
    const mid = t + EH_PC_HOUR_MS / 2;
    while (i + 1 < list.length && list[i + 1].t <= mid) i++;
    if (i >= 0 && mid - list[i].t <= 2 * EH_PC_HOUR_MS) out.set(t, list[i].p);
  }
  return out;
}

// energy: Map|object uur-start(ms) → kWh in dat uur; prices: Map|object uur-start(ms) → €/kWh.
function ehPcCompute(period, energy, prices) {
  const get = (m, t) => {
    if (!m) return null;
    const v = m instanceof Map ? m.get(t) : m[t];
    return ehPcNum(v);
  };
  const H = EH_PC_HOUR_MS;
  const rows = period.buckets.map(b => ({
    t: b.t, end: b.end, kwh: 0, cost: 0, pricedKwh: 0, unpricedKwh: 0,
    hours: 0, measured: 0, priced: 0, missing: 0, bad: 0, future: b.t >= period.until
  }));
  const tot = { kwh: 0, cost: 0, pricedKwh: 0, unpricedKwh: 0, measured: 0, priced: 0, missing: 0, bad: 0 };
  let bi = 0;
  for (let t = period.from; t < period.until; t += H) {
    while (bi < rows.length - 1 && t >= rows[bi].end) bi++;
    const r = rows[bi];
    r.hours++;
    const kwh = get(energy, t);
    if (kwh === null) { r.missing++; tot.missing++; continue; }
    if (kwh < -EH_PC_RESET_KWH || kwh > EH_PC_MAX_HOUR_KWH) { r.bad++; tot.bad++; continue; }
    const k = Math.max(0, kwh), p = get(prices, t);
    r.measured++; tot.measured++;
    r.kwh += k; tot.kwh += k;
    if (p === null) { r.unpricedKwh += k; tot.unpricedKwh += k; continue; }
    r.priced++; tot.priced++;
    r.pricedKwh += k; tot.pricedKwh += k;
    r.cost += k * p; tot.cost += k * p;
  }
  for (const r of rows) {
    r.complete = !r.future && r.hours > 0 && r.missing === 0 && r.bad === 0 && r.priced === r.hours;
    if (!r.measured) { r.kwh = null; r.cost = null; }
    else if (!r.priced) r.cost = null;
  }
  const expected = period.expectedHours;
  const days = (period.until - period.from) / (24 * H);
  const out = {
    rows, expected,
    measured: tot.measured, priced: tot.priced, missing: tot.missing, bad: tot.bad,
    kwh: tot.measured ? tot.kwh : null,
    cost: tot.priced ? tot.cost : null,
    pricedKwh: tot.pricedKwh, unpricedKwh: tot.unpricedKwh,
    avgPrice: tot.pricedKwh > 0 ? tot.cost / tot.pricedKwh : null,
    perDay: tot.priced && days >= 1 ? tot.cost / days : null,
    coverage: expected > 0 ? tot.priced / expected : 0,
    complete: expected > 0 && tot.priced === expected,
    peak: null
  };
  for (const r of rows) if (Number.isFinite(r.cost) && (!out.peak || r.cost > out.peak.cost)) out.peak = { t: r.t, cost: r.cost, kwh: r.kwh };
  return out;
}

if (typeof module !== 'undefined' && module) {
  try {
    if (module.exports) Object.assign(module.exports, { EH_PC_HOUR_MS, EH_PC_KINDS, ehPcNum, ehPcStart, ehPcPeriod, ehPcPricesFromStates, ehPcCompute });
  } catch (_) {}
}
