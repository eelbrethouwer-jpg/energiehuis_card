#!/usr/bin/env node
'use strict';
// Gebruik:
//   node tools/prijsmodel/cli.cjs backtest <dagen.json> [horizon=3]
//   node tools/prijsmodel/cli.cjs predict  <dagen.json> <weer.json> [uitvoer.json]
// dagen.json: [{ "day": "2026-11-01", "avg": 0.21, "wind": 6.2, "cloud": 70, "temp": 8.5 }, ...]  (avg in €/kWh, wind in m/s)
// weer.json:  [{ "day": "2026-12-07", "wind": 4.1, "cloud": 90, "temp": 3 }, ...]
// Alleen lokaal rekenen: geen netwerk, geen schrijfacties naar Home Assistant.
const fs = require('fs');
const { walkForward, predict, sensorPayload } = require('./model.cjs');
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const pct = v => (v * 100).toFixed(1) + '%';
const [cmd, a, b, c] = process.argv.slice(2);
if (cmd === 'backtest' && a) {
  const h = Number(b) || 3, r = walkForward(read(a), { horizon: h });
  console.log(`Terugtest op ${r.rows.length} dagen, ${h} dag(en) vooruit (gemeten weer als invoer: een bovengrens).`);
  for (const [k, s] of Object.entries(r.summary)) console.log(`${k.padEnd(8)} gemiddelde fout ${pct(s.mae)} | signalen ${s.signals}, goed ${s.hits}, verkeerde kant ${s.wrongWay}`);
  console.log(r.beatsBaselines ? 'Het model verslaat de eenvoudige alternatieven.' : 'Het model verslaat de eenvoudige alternatieven NIET: gebruik het niet.');
} else if (cmd === 'predict' && a && b) {
  const rows = predict(read(a), read(b));
  const out = JSON.stringify(sensorPayload(rows), null, 2);
  if (c) fs.writeFileSync(c, out + '\n'); else console.log(out);
} else {
  console.error('Gebruik: backtest <dagen.json> [horizon] | predict <dagen.json> <weer.json> [uitvoer.json]');
  process.exit(2);
}
