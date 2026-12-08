#!/usr/bin/env node
'use strict';
// Haalt openbare gegevens op voor de terugtest van het prijsmodel en schrijft dagen.json (formaat van cli.cjs).
// Gebruik: node tools/prijsmodel/fetch-data.cjs [uitvoer=dagen.json] [start=2025-01-01] [eind=gisteren]
// Bronnen (geen sleutel nodig, alleen lezen):
//  - Day-ahead prijzen NL: api.energy-charts.info/price?bzn=NL (EUR/MWh; uurwaarden, sinds 1-10-2025 kwartierwaarden).
//    start/end zijn kalenderdagen in lokale tijd en beide inclusief.
//  - Weer: archive-api.open-meteo.com (uurwaarden, gemeten/heranalyse) voor een algemeen punt in midden-Nederland,
//    bewust NIET een huisadres. De archiefdata loopt enkele dagen achter: ontbrekend weer wordt null.
// Per Amsterdamse kalenderdag: avg = gemiddelde van alle prijspunten / 1000 (€/kWh); dagen met minder dan 90% van de
// verwachte punten worden overgeslagen. wind (m/s), cloud (%) en temp (°C) zijn daggemiddelden over de uren.
// Geen extra pakketten; vraagt per kwartaal één keer per bron, rustig achter elkaar. De data blijft lokaal.
const fs = require('fs');

const TZ = 'Europe/Amsterdam';
const LAT = 52.1, LON = 5.3; // algemeen punt midden-Nederland
const PAUSE_MS = 1500;
const MIN_COVER = 0.9;

const dayFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayKey = sec => dayFmt.format(new Date(sec * 1000));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const addDays = (key, n) => { const d = new Date(key + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// Lengte van een Amsterdamse kalenderdag in seconden (82800, 86400 of 90000 bij zomer-/wintertijd).
function dayLengthSec(key) {
  const base = Date.parse(key + 'T00:00:00Z') - 3 * 3600000;
  let n = 0;
  for (let i = 0; i < 30; i++) if (dayFmt.format(new Date(base + i * 3600000)) === key) n++;
  return n * 3600;
}

// Blokken van maximaal een kalenderkwartaal.
function quarters(start, end) {
  const out = [];
  let s = start;
  while (s <= end) {
    const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7));
    const qEndMonth = Math.ceil(m / 3) * 3;
    const qEnd = new Date(Date.UTC(y, qEndMonth, 0)).toISOString().slice(0, 10); // laatste dag van het kwartaal
    const e = qEnd < end ? qEnd : end;
    out.push([s, e]);
    s = addDays(e, 1);
  }
  return out;
}

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'energiehuis-prijsmodel-backtest' } });
      if (res.ok) return await res.json();
      if (attempt >= 4 || (res.status < 500 && res.status !== 429)) throw new Error(`HTTP ${res.status} voor ${url}`);
    } catch (e) {
      if (attempt >= 4) throw e;
    }
    await sleep(PAUSE_MS * 2 ** attempt);
  }
}

async function fetchPrices(start, end) {
  const j = await getJson(`https://api.energy-charts.info/price?bzn=NL&start=${start}&end=${end}`);
  if (!Array.isArray(j.unix_seconds) || !Array.isArray(j.price)) throw new Error('Onverwachte vorm van energy-charts-respons');
  if (j.unit && !/EUR\s*\/\s*MWh/i.test(j.unit)) throw new Error(`Onverwachte eenheid: ${j.unit}`);
  const per = new Map(); // dag -> { sum, n, times[] }
  for (let i = 0; i < j.unix_seconds.length; i++) {
    const t = j.unix_seconds[i], p = j.price[i];
    if (!Number.isFinite(t) || p === null || !Number.isFinite(p)) continue;
    const k = dayKey(t);
    if (k < start || k > end) continue;
    const d = per.get(k) || { sum: 0, n: 0, times: [] };
    d.sum += p; d.n++; d.times.push(t);
    per.set(k, d);
  }
  const out = new Map(), skipped = [];
  for (const [k, d] of per) {
    d.times.sort((a, b) => a - b);
    let step = Infinity;
    for (let i = 1; i < d.times.length; i++) step = Math.min(step, d.times[i] - d.times[i - 1]);
    if (!Number.isFinite(step) || step <= 0) step = 3600;
    const expected = dayLengthSec(k) / step;
    if (d.n < MIN_COVER * expected) { skipped.push(`${k} (${d.n}/${expected})`); continue; }
    out.set(k, { avg: Math.round(d.sum / d.n / 1000 * 100000) / 100000, points: d.n, step });
  }
  return { out, skipped };
}

async function fetchWeather(start, end) {
  const url = 'https://archive-api.open-meteo.com/v1/archive?' + new URLSearchParams({
    latitude: String(LAT), longitude: String(LON), start_date: start, end_date: end,
    hourly: 'wind_speed_10m,cloud_cover,temperature_2m', wind_speed_unit: 'ms', timezone: TZ,
  });
  const j = await getJson(url);
  const h = j.hourly;
  if (!h || !Array.isArray(h.time)) throw new Error('Onverwachte vorm van Open-Meteo-respons');
  if (j.hourly_units && j.hourly_units.wind_speed_10m !== 'm/s') throw new Error(`Windeenheid is ${j.hourly_units.wind_speed_10m}, verwacht m/s`);
  const acc = new Map();
  for (let i = 0; i < h.time.length; i++) {
    const k = h.time[i].slice(0, 10); // lokale tijd, dus Amsterdamse kalenderdag
    const d = acc.get(k) || { hours: 0, wind: [], cloud: [], temp: [] };
    d.hours++;
    for (const [f, src] of [['wind', 'wind_speed_10m'], ['cloud', 'cloud_cover'], ['temp', 'temperature_2m']]) {
      const v = h[src] && h[src][i];
      if (v !== null && v !== undefined && Number.isFinite(v)) d[f].push(v);
    }
    acc.set(k, d);
  }
  const out = new Map();
  const mean = (a, hours) => (a.length >= MIN_COVER * hours ? Math.round(a.reduce((s, v) => s + v, 0) / a.length * 100) / 100 : null);
  for (const [k, d] of acc) out.set(k, { wind: mean(d.wind, d.hours), cloud: mean(d.cloud, d.hours), temp: mean(d.temp, d.hours) });
  return out;
}

async function main() {
  const [outFile = 'dagen.json', startArg = '2025-01-01', endArg] = process.argv.slice(2);
  const end = endArg || addDays(dayFmt.format(new Date()), -1);
  const prices = new Map(), weather = new Map(), skipped = [], problems = [];
  const blocks = quarters(startArg, end);
  for (const [s, e] of blocks) {
    try {
      const p = await fetchPrices(s, e);
      for (const [k, v] of p.out) prices.set(k, v);
      skipped.push(...p.skipped);
    } catch (err) { problems.push(`prijzen ${s}..${e}: ${err.message}`); }
    await sleep(PAUSE_MS);
    try {
      for (const [k, v] of await fetchWeather(s, e)) weather.set(k, v);
    } catch (err) { problems.push(`weer ${s}..${e}: ${err.message}`); }
    await sleep(PAUSE_MS);
    console.error(`${s}..${e}: klaar`);
  }
  const days = [], missing = [];
  for (let k = startArg; k <= end; k = addDays(k, 1)) {
    const p = prices.get(k), w = weather.get(k) || { wind: null, cloud: null, temp: null };
    if (!p) { if (!skipped.some(s => s.startsWith(k))) missing.push(k); continue; }
    days.push({ day: k, avg: p.avg, wind: w.wind, cloud: w.cloud, temp: w.temp });
  }
  fs.writeFileSync(outFile, JSON.stringify(days, null, 1) + '\n');
  const noWeather = days.filter(d => d.wind === null || d.cloud === null || d.temp === null).map(d => d.day);
  const nonPositive = days.filter(d => d.avg <= 0).map(d => d.day);
  console.error(`Geschreven: ${outFile} met ${days.length} dagen (${startArg} t/m ${end}).`);
  console.error(`Overgeslagen prijsdagen (<${MIN_COVER * 100}% punten): ${skipped.length}${skipped.length ? ' ' + skipped.join(', ') : ''}`);
  console.error(`Prijsdagen zonder enig punt bij de bron: ${missing.length}${missing.length ? ' ' + missing.join(', ') : ''}`);
  console.error(`Dagen zonder (volledig) weer: ${noWeather.length}${noWeather.length ? ' ' + noWeather.join(', ') : ''}`);
  console.error(`Dagen met gemiddelde prijs <= 0 (telt het model niet mee): ${nonPositive.length}${nonPositive.length ? ' ' + nonPositive.join(', ') : ''}`);
  if (problems.length) { console.error('Niet bereikbaar of fout:\n  ' + problems.join('\n  ')); process.exitCode = 1; }
}

main().catch(err => { console.error(err); process.exit(1); });
