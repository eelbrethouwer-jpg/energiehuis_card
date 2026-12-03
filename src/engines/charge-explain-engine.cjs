'use strict';
// Uitleg bij een laadplan (zuivere motor, alleen lezen): waarom zijn deze laadmomenten gekozen,
// hoe betrouwbaar is de invoer en wat is de marge tot vertrek. Geen HA, DOM, opslag of servicecalls.
// Invoer is de uitkomst van eh17Plan (ongewijzigd) plus dezelfde uurprijzen; er wordt niets aangestuurd.

function ehCxNum(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function ehCxHour(ms) { return new Date(ms).toISOString().slice(11, 16) + ' UTC'; }

// Prijsstatistiek over de hele uren tussen nu en vertrek, met ontbrekende uren expliciet geteld.
function ehCxWindow(prices, nowMs, endMs) {
  const byHour = new Map();
  for (const v of Array.isArray(prices) ? prices : []) {
    const t = Date.parse(v && v.t), p = ehCxNum(v && v.p);
    if (!Number.isFinite(t) || t % 3600000 !== 0 || p === null) continue;
    if (t + 3600000 <= nowMs || t >= endMs) continue;
    byHour.set(t, p);
  }
  const expected = [];
  for (let t = Math.floor(nowMs / 3600000) * 3600000; t < endMs; t += 3600000) expected.push(t);
  const values = expected.filter(t => byHour.has(t)).map(t => byHour.get(t));
  const sorted = values.slice().sort((a, b) => a - b);
  return {
    byHour, expectedHours: expected.length, pricedHours: values.length,
    missingHours: expected.length - values.length,
    min: sorted.length ? sorted[0] : null, max: sorted.length ? sorted[sorted.length - 1] : null,
    avg: values.length ? values.reduce((s, v) => s + v, 0) / values.length : null,
    sorted
  };
}

function ehCxExplain(input) {
  const { plan, prices, now, departure, needKwh } = input || {};
  const baseline = input && input.baseline;
  const out = { verdict: 'error', summary: '', slots: [], window: null, warnings: [], savingsVsDirect: null, finishMarginHours: null, requiredWallKwToFinish: null };
  if (!plan) { out.summary = 'Geen laadplan beschikbaar.'; return out; }
  if (plan.error) { out.summary = plan.error; out.warnings.push(plan.error); return out; }
  const nowMs = now instanceof Date ? now.getTime() : Number(now), endMs = Date.parse(departure);
  const need = ehCxNum(needKwh);
  const w = ehCxWindow(prices, nowMs, endMs);
  out.window = { expectedHours: w.expectedHours, pricedHours: w.pricedHours, missingHours: w.missingHours, min: w.min, max: w.max, avg: w.avg };
  const mode = plan.mode;
  if (mode === 'pause') {
    out.verdict = 'pause'; out.summary = 'Laden staat gepauzeerd: er is geen laadmoment gepland.'; return out;
  }
  const selected = Array.isArray(plan.selected) ? plan.selected : [];
  const total = ehCxNum(plan.totalKwh) || 0, remaining = ehCxNum(plan.remaining) || 0;
  out.verdict = remaining <= 0.05 && total > 0 ? 'complete' : total > 0 ? 'partial' : 'none';

  out.slots = selected.map(s => {
    const price = ehCxNum(s.price);
    const rank = price === null ? null : w.sorted.filter(v => v < price).length + 1;
    const vsAvg = price !== null && w.avg !== null ? price - w.avg : null;
    let reason;
    if (mode === 'direct') reason = 'Direct laden: zo snel mogelijk, prijs speelt geen rol.';
    else if (mode === 'sun') reason = 'Voorspeld zonne-overschot ' + (ehCxNum(s.surplus) === null ? 'onbekend' : ehCxNum(s.surplus).toFixed(1) + ' kW') + '; prijs niet leidend.';
    else if (price === null) reason = 'Prijs onbekend.';
    else reason = 'Prijsrang ' + rank + ' van ' + w.pricedHours + ' bekende uren' + (price < 0 ? ' (negatieve prijs: laden levert geld op)' : '') + '.';
    return { start: s.slotStart, end: s.slotEnd, price, rank, of: w.pricedHours, vsAvg, kWh: s.kWh, wallKw: s.wallKw, reason };
  });

  // Marge: hoeveel uur voor vertrek is het laden klaar (failsafe-inzicht).
  if (selected.length) out.finishMarginHours = (endMs - Math.max(...selected.map(s => s.slotEnd))) / 3600000;
  const eff = ehCxNum(plan.efficiency) || 0.9;
  if (need !== null && remaining > 0.05 && endMs > nowMs) {
    out.requiredWallKwToFinish = remaining / eff / ((endMs - nowMs) / 3600000);
  }
  if (baseline && !baseline.error && ehCxNum(plan.cost) !== null && ehCxNum(baseline.cost) !== null && (baseline.remaining || 0) <= 0.05 && remaining <= 0.05) {
    out.savingsVsDirect = baseline.cost - plan.cost;
  }

  // Waarschuwingen over invoerkwaliteit: nooit stilzwijgend aannemen.
  if (plan.houseKnown === false) out.warnings.push('Huisbelasting onbekend: 2.000 W aangenomen voor de 1x40 A-grens.');
  if (w.missingHours > 0) out.warnings.push(w.missingHours + ' van ' + w.expectedHours + ' uren tot vertrek hebben geen prijs en zijn niet meegenomen.');
  if (mode === 'sun' && plan.cost === null) out.warnings.push('Opbrengst/kosten van zonneladen onbekend: geen terugleververgoeding ingesteld.');
  if (remaining > 0.05) {
    out.warnings.push('Niet alles past voor vertrek: nog ' + remaining.toFixed(1) + ' kWh. Vroeger starten, hoger vermogen of lagere behoefte nodig.');
  }
  if (out.finishMarginHours !== null && out.finishMarginHours < 1 && remaining <= 0.05) {
    out.warnings.push('Weinig marge: laden eindigt minder dan 1 uur voor vertrek.');
  }
  if (out.slots.some(s => s.price !== null && s.price < 0)) out.warnings.push('Plan bevat uren met negatieve prijs.');

  const kwh = total.toFixed(1);
  const fmt = typeof input.formatTime === 'function' ? input.formatTime : ehCxHour;
  const first = selected[0] ? fmt(selected[0].slotStart) : null, last = selected.length ? fmt(selected[selected.length - 1].slotEnd) : null;
  out.summary = out.verdict === 'none'
    ? 'Geen geschikt laadmoment gevonden.'
    : (out.verdict === 'complete' ? 'Plan laadt ' + kwh + ' kWh' : 'Plan laadt slechts ' + kwh + ' van ' + (need === null ? '?' : need.toFixed(1)) + ' kWh') +
      ' in ' + selected.length + ' tijdvak(ken), van ' + first + ' tot ' + last + '.' +
      (out.savingsVsDirect !== null ? ' Besparing t.o.v. direct laden: EUR ' + out.savingsVsDirect.toFixed(2) + '.' : '');
  return out;
}

if (typeof module !== 'undefined' && module) {
  try {
    if (module.exports) Object.assign(module.exports, { ehCxNum, ehCxWindow, ehCxExplain });
  } catch (_) {}
}
