// (max. 90 items i.v.m. de paginagrens van de API) Schrijft continu boodschappen (gesimuleerd) tot de server stopt; schrijft de BEVESTIGDE namen weg. Bewijst: geen verlies tussen back-up en stop.
//   node fp-writer.mjs <poort> <uitvoer>
import { writeFileSync } from 'node:fs';
const [port, out] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}`; let cookie = ''; const acked = [];
async function call(method, path, body) {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-fh': '1', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const s = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).filter((c) => c.startsWith('fh_session=')); if (s.length) cookie = s.join('; ');
  if (!r.ok) throw new Error(String(r.status)); return r.json().catch(() => null);
}
await call('POST', '/api/login', { email: 'papa@gezin-simulatie.invalid', password: 'simulatie-wachtwoord-123' });
process.on('SIGTERM', () => { writeFileSync(out, JSON.stringify(acked)); process.exit(0); });
const lists = (await call('GET', '/api/bootstrap')).lists; const list = lists[0].id;
for (let i = 0; i < 90; i++) {
  const name = `W-${i}`;
  try { await call('POST', `/api/shopping/lists/${list}/items`, { name, quantity: '1' }); acked.push(name); } catch { /* server weg of fout: NIET bevestigd, telt niet mee */ }
  if (i % 5 === 0) writeFileSync(out, JSON.stringify(acked));
  await new Promise((r) => setTimeout(r, 120));
}
writeFileSync(out, JSON.stringify(acked));
