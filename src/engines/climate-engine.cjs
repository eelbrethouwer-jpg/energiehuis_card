'use strict';
// Klimaatanalyse (toekomst): zuivere rekenfuncties voor energie per functie, draaitijd, gradendagen en rendement.
// Geen Home Assistant, geen DOM, geen opslag, geen netwerk. Nog niet in de bundel opgenomen; wordt aangesloten zodra er een pagina is.
// Onbekende of ongeldige waarden blijven onbekend (null), nooit 0.

const EH_CL_HOUR_MS = 3600000;

function ehClNum(v) {
  if (v === null || v === undefined || v === '' || v === 'unknown' || v === 'unavailable') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function ehClSeries(points) {
  return (Array.isArray(points) ? points : [])
    .map(p => ({ t: Number(p && p.t), v: ehClNum(p && p.v) }))
    .filter(p => Number.isFinite(p.t) && p.v !== null)
    .sort((a, b) => a.t - b.t);
}

// Herkent het type energiesensor uit minstens 3 punten:
//  'counter' = oplopende teller (daalt alleen bij een reset naar bijna 0),
//  'daily'   = dagwaarde die na middernacht terugvalt en daarna weer oploopt,
//  'unknown' = te weinig of geen duidelijk patroon.
function ehClDetectKind(points) {
  const s = ehClSeries(points);
  if (s.length < 3) return 'unknown';
  let up = 0, down = 0, maxV = 0;
  for (let i = 1; i < s.length; i++) {
    if (s[i].v > s[i - 1].v) up++; else if (s[i].v < s[i - 1].v) down++;
    maxV = Math.max(maxV, s[i].v);
  }
  if (up === 0) return 'unknown';
  if (down === 0) return 'counter';
  // Dalingen: bij een dagwaarde vallen ze terug naar (bijna) 0 en gebeuren hoogstens eens per dag.
  const spanDays = Math.max(1, (s[s.length - 1].t - s[0].t) / (24 * EH_CL_HOUR_MS));
  let resetsToZero = 0;
  for (let i = 1; i < s.length; i++) if (s[i].v < s[i - 1].v && s[i].v <= Math.max(0.05 * s[i - 1].v, 0.1)) resetsToZero++;
  if (resetsToZero === down && down <= Math.ceil(spanDays) + 1) return 'daily';
  return 'unknown';
}

// Verbruikte hoeveelheid in een venster. Een daling telt als reset: de nieuwe stand telt volledig mee als toename sinds 0.
// Zonder twee punten in het venster is het resultaat onbekend (null).
function ehClUsage(points, startMs, endMs) {
  const s = ehClSeries(points).filter(p => p.t <= endMs);
  if (s.length < 2) return null;
  // Begin met de laatste stand op of voor het venster, zodat het eerste stuk meetelt.
  let i0 = 0;
  for (let i = 0; i < s.length; i++) if (s[i].t <= startMs) i0 = i;
  const w = s.slice(i0);
  if (w.length < 2) return null;
  let total = 0, resets = 0;
  for (let i = 1; i < w.length; i++) {
    if (w[i].t < startMs) continue;
    const d = w[i].v - w[i - 1].v;
    if (d >= 0) total += d; else { total += w[i].v; resets++; }
  }
  return { value: total, resets, points: w.length };
}

// Verbruik per dagkolom (lokale dag via dayStarts: array van beginmomenten). Onbekende dagen blijven null.
function ehClDaily(points, dayStarts) {
  const out = [];
  for (let i = 0; i < dayStarts.length; i++) {
    const end = i + 1 < dayStarts.length ? dayStarts[i + 1] : dayStarts[i] + 24 * EH_CL_HOUR_MS;
    const u = ehClUsage(points, dayStarts[i], end);
    out.push({ t: dayStarts[i], value: u ? u.value : null, resets: u ? u.resets : 0 });
  }
  return out;
}

// Rendement of COP: geleverde gedeeld door verbruikte energie. Onder een minimum aan verbruik is het onbekend.
function ehClCop(delivered, consumed, minConsumed) {
  const d = ehClNum(delivered), c = ehClNum(consumed), min = minConsumed === undefined ? 0.1 : minConsumed;
  if (d === null || c === null || c < min || d < 0) return null;
  return d / c;
}

// Gradendagen: som over dagen van max(0, basis - daggemiddelde). Onbekende dagen tellen niet mee en worden geteld.
function ehClDegreeDays(dayMeans, base) {
  const b = base === undefined ? 18 : base;
  let sum = 0, known = 0, unknown = 0;
  for (const m of Array.isArray(dayMeans) ? dayMeans : []) {
    const n = ehClNum(m);
    if (n === null) { unknown++; continue; }
    known++; sum += Math.max(0, b - n);
  }
  return { value: sum, known, unknown };
}

// Draaitijd per toestand (bijvoorbeeld hvac_action: heating, cooling, idle) uit toestandswijzigingen in een venster.
// events: [{t, state}] gesorteerd; de toestand geldt tot de volgende wijziging. Tijd vóór de eerste bekende toestand is onbekend.
function ehClRuntime(events, startMs, endMs) {
  const ev = (Array.isArray(events) ? events : [])
    .map(e => ({ t: Number(e && e.t), state: e && e.state }))
    .filter(e => Number.isFinite(e.t) && typeof e.state === 'string')
    .sort((a, b) => a.t - b.t);
  const hours = {};
  let known = 0;
  for (let i = 0; i < ev.length; i++) {
    const from = Math.max(ev[i].t, startMs), to = Math.min(i + 1 < ev.length ? ev[i + 1].t : endMs, endMs);
    // Onbekend of niet beschikbaar beëindigt de vorige toestand en telt zelf niet als draaitijd.
    if (to <= from || ev[i].state === 'unknown' || ev[i].state === 'unavailable') continue;
    const h = (to - from) / EH_CL_HOUR_MS;
    hours[ev[i].state] = (hours[ev[i].state] || 0) + h;
    known += h;
  }
  const total = (endMs - startMs) / EH_CL_HOUR_MS;
  return { hours, knownHours: known, unknownHours: Math.max(0, total - known) };
}

// Opwarm- of afkoelsnelheid (K per uur) uit temperatuurpunten: kleinste-kwadratenhelling over het venster.
function ehClTempRate(points) {
  const s = ehClSeries(points);
  if (s.length < 3) return null;
  const t0 = s[0].t, xs = s.map(p => (p.t - t0) / EH_CL_HOUR_MS), ys = s.map(p => p.v);
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  if (sxx === 0) return null;
  return { perHour: sxy / sxx, spanHours: xs[n - 1] - xs[0], points: n };
}

// Energiehandtekening: lineaire regressie van energie tegen gradendagen per dag. Vereist minstens 5 dagen met beide waarden.
// Geeft helling (kWh per gradendag), basisverbruik (intercept), r² en de dagen die meer dan 2 standaardafwijkingen afwijken.
function ehClSignature(days) {
  const rows = (Array.isArray(days) ? days : [])
    .map(d => ({ t: d && d.t, x: ehClNum(d && d.degreeDays), y: ehClNum(d && d.energy) }))
    .filter(d => d.x !== null && d.y !== null);
  if (rows.length < 5) return null;
  const n = rows.length, mx = rows.reduce((a, r) => a + r.x, 0) / n, my = rows.reduce((a, r) => a + r.y, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (const r of rows) { sxx += (r.x - mx) ** 2; sxy += (r.x - mx) * (r.y - my); syy += (r.y - my) ** 2; }
  if (sxx === 0) return null;
  const slope = sxy / sxx, intercept = my - slope * mx, r2 = syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
  const res = rows.map(r => r.y - (intercept + slope * r.x));
  const sd = Math.sqrt(res.reduce((a, v) => a + v * v, 0) / Math.max(1, n - 2));
  const outliers = sd > 0 ? rows.filter((r, i) => Math.abs(res[i]) > 2 * sd).map(r => r.t) : [];
  return { slope, intercept, r2, sd, days: n, outliers };
}

// Tegenstrijdige werking: uren waarin twee toestandsreeksen tegelijk actief zijn (bijvoorbeeld verwarmen en koelen).
function ehClOverlapHours(heat, cool, startMs, endMs) {
  const toIntervals = (events, active) => {
    const ev = (Array.isArray(events) ? events : []).filter(e => Number.isFinite(Number(e && e.t))).sort((a, b) => a.t - b.t);
    const out = [];
    for (let i = 0; i < ev.length; i++) {
      if (!active(ev[i].state)) continue;
      const a = Math.max(ev[i].t, startMs), b = Math.min(i + 1 < ev.length ? ev[i + 1].t : endMs, endMs);
      if (b > a) out.push([a, b]);
    }
    return out;
  };
  const A = toIntervals(heat, s => s === 'heating'), B = toIntervals(cool, s => s === 'cooling');
  let ms = 0;
  for (const [a1, a2] of A) for (const [b1, b2] of B) { const o = Math.min(a2, b2) - Math.max(a1, b1); if (o > 0) ms += o; }
  return ms / EH_CL_HOUR_MS;
}

if (typeof module !== 'undefined' && module) {
  try {
    if (module.exports) Object.assign(module.exports, { EH_CL_HOUR_MS, ehClNum, ehClSeries, ehClDetectKind, ehClUsage, ehClDaily, ehClCop, ehClDegreeDays, ehClRuntime, ehClTempRate, ehClSignature, ehClOverlapHours });
  } catch (_) {}
}
