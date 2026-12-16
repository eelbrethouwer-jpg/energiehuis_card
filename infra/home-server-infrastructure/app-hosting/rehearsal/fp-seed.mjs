// Vult een (lokale, fictieve) Familie planner via de echte API en schrijft een vingerafdruk van de inhoud. Alleen gesimuleerde gegevens.
//   node fp-seed.mjs seed <poort> <uitvoer.json> | node fp-seed.mjs fingerprint <poort> <uitvoer.json>
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const [mode, port, out] = process.argv.slice(2);
const base = `http://127.0.0.1:${port}`;
const EMAIL = 'papa@gezin-simulatie.invalid', PASS = 'simulatie-wachtwoord-123';
let cookie = '';
async function call(method, path, body) {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-fh': '1', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const set = r.headers.getSetCookie?.() ?? [];
  const sess = set.map((c) => c.split(';')[0]).filter((c) => c.startsWith('fh_session='));
  if (sess.length) cookie = sess.join('; ');
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { /* geen JSON */ }
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${text.slice(0, 120)}`);
  return json;
}
const strip = (v) => JSON.parse(JSON.stringify(v, (k, x) => (['last_seen', 'created_at', 'updated_at', 'token', 'pass_hash'].includes(k) ? undefined : x)));
if (mode === 'seed') {
  await call('POST', '/api/setup', { family_name: 'Simulatiegezin', name: 'Papa', email: EMAIL, password: PASS });
  await call('POST', '/api/members', { name: 'Mama', role: 'adult', color: '#e91e63' }).catch(() => null);
  const boot = await call('GET', '/api/bootstrap');
  const list = boot.lists[0].id;
  for (const [name, qty] of [['Melk', '2'], ['Brood', '1'], ['Kaas', '1'], ['Appels', '6']]) await call('POST', `/api/shopping/lists/${list}/items`, { name, quantity: qty });
  for (const title of ['Afwas doen', 'Wasmand legen', 'Tas inpakken']) await call('POST', '/api/tasks', { title, stars: 1 }).catch((e) => { throw e; });
  const start = new Date(Date.now() + 86400000); start.setUTCHours(9, 0, 0, 0);
  await call('POST', '/api/events', { title: 'Tandarts (simulatie)', starts_at: start.toISOString(), ends_at: new Date(start.getTime() + 3600000).toISOString() }).catch(() => null);
}
if (mode === 'fingerprint') await call('POST', '/api/login', { email: EMAIL, password: PASS });
const boot = await call('GET', '/api/bootstrap');
const lists = []; for (const l of boot.lists) lists.push({ name: l.name, items: strip(await call('GET', `/api/shopping/lists/${l.id}/items`)).map((i) => ({ name: i.name, quantity: i.quantity, checked: i.checked ?? i.done ?? null })) });
const tasks = strip(await call('GET', '/api/tasks'));
const snap = { members: boot.members.map((m) => ({ name: m.name, role: m.role })), family: boot.family.name, lists, taskTitles: (Array.isArray(tasks) ? tasks : tasks.tasks ?? []).map((t) => t.title).sort() };
const fp = createHash('sha256').update(JSON.stringify(snap)).digest('hex');
writeFileSync(out, JSON.stringify({ fingerprint: fp, counts: { members: snap.members.length, lists: lists.length, items: lists.reduce((a, l) => a + l.items.length, 0), tasks: snap.taskTitles.length }, snap }, null, 2));
console.log(`${mode}: ${fp.slice(0, 12)} leden=${snap.members.length} items=${lists.reduce((a, l) => a + l.items.length, 0)} taken=${snap.taskTitles.length}`);
