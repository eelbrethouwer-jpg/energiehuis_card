'use strict';
// Read-only Home Assistant readiness check. Never writes agent state.
const fs = require('node:fs');
const { validateConfig, reading, HomeAssistantReader } = require('./lib.cjs');

const POWER = new Set(['net', 'solar', 'charger', 'house', 'practice']);
const COST = new Set(['electricityCostToday', 'electricityCostMonth', 'electricityCostYear', 'gasCostMonth']);
const REQUIRED = new Set(['net', 'solar', 'charger', 'price']);

function expectedUnit(key, unit) {
  const u = String(unit || '').trim().toLowerCase().replace(/\s/g, '');
  if (POWER.has(key)) return ['w', 'kw'].includes(u);
  if (key === 'price') return ['€/kwh', 'eur/kwh', '€ /kwh'.replace(/\s/g, '')].includes(u);
  if (COST.has(key)) return ['€', 'eur'].includes(u);
  if (key === 'waterToday') return ['l', 'm³', 'm3'].includes(u);
  if (key === 'gasToday') return ['m³', 'm3', 'kwh'].includes(u);
  return null;
}

function inspect(states, config, now = Date.now()) {
  const keys = new Set([...REQUIRED, ...Object.keys(config.entities)]);
  const checks = [];
  for (const key of keys) {
    const id = config.entities[key] || '';
    const r = reading(states, id, now, config.sensorMaxAgeMinutes * 60000);
    const unit = id ? states[id]?.attributes?.unit_of_measurement || null : null;
    const unitOk = r.quality === 'measured' ? expectedUnit(key, unit) : null;
    let status = r.quality === 'measured' ? 'ok' : r.quality;
    if (r.quality === 'measured' && unitOk === false) status = 'unit_check';
    checks.push({ source: key, entityId: id || null, required: REQUIRED.has(key),
      status, unit, measuredAt: r.measuredAt || r.lastSeen || null });
  }
  const ready = checks.filter(c => c.required).every(c => c.status === 'ok');
  return { schema: 'energy-agent-doctor/1', checkedAt: new Date(now).toISOString(),
    coreReady: ready, checks, notes: [
      'Alleen GET /api/states uitgevoerd. Geen apparaatbediening of opslag.',
      'Een oude tijdstempel kan ook een stabiele sensor betekenen. Controleer die in Home Assistant.',
      'coreReady controleert de vier kernbronnen, geen volledige installatie of historische juistheid.'
    ] };
}

async function diagnose(raw, token, options = {}) {
  const config = validateConfig(raw);
  const reader = options.reader || new HomeAssistantReader(config.homeAssistantUrl, token);
  const states = await reader.states();
  return inspect(states, config, options.now ?? Date.now());
}

if (require.main === module) {
  (async () => {
    const file = process.argv[2];
    if (!file || process.argv.length !== 3) throw Error('Gebruik: node agent/doctor.cjs config.json');
    const config = JSON.parse(fs.readFileSync(file, 'utf8'));
    const report = await diagnose(config, process.env.HA_TOKEN);
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (!report.coreReady) process.exitCode = 2;
  })().catch(() => {
    // Do not print URLs, credentials or response bodies from the transport.
    process.stderr.write('Controle mislukt. Controleer configuratie, HA_TOKEN en bereikbaarheid van Home Assistant.\n');
    process.exitCode = 1;
  });
}
module.exports = { inspect, diagnose, expectedUnit };
