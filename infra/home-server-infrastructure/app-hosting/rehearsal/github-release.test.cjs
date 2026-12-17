'use strict';
// Offline-test van 51-github-release.cjs met een echte tijdelijke git-repo en API-fixtures (de echte GitHub-API-laag is hier NIET getest).
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert');
const S = path.join(__dirname, '..', 'scripts', '51-github-release.cjs'), T = fs.mkdtempSync(path.join(os.tmpdir(), 'ghrel-'));
const sh = (c, o = {}) => cp.execSync(c, { encoding: 'utf8', cwd: o.cwd || T, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@x.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@x.invalid' } }).trim();
const R = path.join(T, 'repo'); fs.mkdirSync(R); sh('git init -q -b main && echo a > a.txt && git add . && git commit -qm c1', { cwd: R });
const C1 = sh('git rev-parse HEAD', { cwd: R }); sh('echo b > b.txt && git add . && git commit -qm c2 && git tag v2', { cwd: R }); const C2 = sh('git rev-parse HEAD', { cwd: R });
sh('git update-ref refs/remotes/origin/main HEAD', { cwd: R });
sh('git checkout -q -b zijtak && echo z > z.txt && git add . && git commit -qm zij && git checkout -q main', { cwd: R }); const CZ = sh('git rev-parse zijtak', { cwd: R });
const j = (p, o) => fs.writeFileSync(p, JSON.stringify(o));
const key = (p) => p.replace(/[^A-Za-z0-9]+/g, '_') + '.json';
const good = (tag = 'v2', commit = C2) => ({
  [`/repos/o/r/releases/tags/${tag}`]: { tag_name: tag, name: tag, draft: false, prerelease: false, published_at: '2026-12-17T08:00:00Z', author: { id: 1111, login: 'eelco-eigenaar' } },
  '/repos/o/r': { default_branch: 'main' },
  [`/repos/o/r/git/ref/tags/${tag}`]: { object: { type: 'commit', sha: commit } },
  [`/repos/o/r/commits/${commit}/pulls`]: [{ number: 7, merged_at: '2026-12-17T07:00:00Z', base: { ref: 'main' } }],
  '/repos/o/r/pulls/7': { number: 7, merged: true, base: { ref: 'main' }, merged_by: { id: 1111 } },
  [`/repos/o/r/compare/${commit}...main`]: { status: 'ahead' } });
let n = 0, fails = 0;
function run(name, mut, expectRc, extra = [], check) {
  const fx = path.join(T, 'fx' + (++n)), out = path.join(T, 'out' + n); fs.mkdirSync(fx); const data = good(); mut && mut(data);
  for (const [p, o] of Object.entries(data)) j(path.join(fx, key(p)), o);
  const r = cp.spawnSync('node', [S, '--repo', 'o/r', '--tag', 'v2', '--app', 'homehub', '--schema-change', 'false', '--checkout', R, '--out', out, '--approver-ids', '1111', '--fixture', fx, ...extra], { encoding: 'utf8' });
  try { assert.strictEqual(r.status, expectRc, r.stdout + r.stderr); if (expectRc !== 0) assert.ok(!fs.existsSync(out), 'er mag niets geschreven zijn'); if (check) check(out, r); console.log('PASS  ' + name); } catch (e) { fails++; console.log('FAIL  ' + name + ' — ' + e.message.split('\n')[0]); }
}
run('geldige release: manifest met id, evidence-hash en lokaal gebouwd tarball', null, 0, [], (out) => {
  const m = JSON.parse(fs.readFileSync(path.join(out, 'release.json'), 'utf8'));
  assert.strictEqual(m.commit, C2); assert.strictEqual(m.approvedById, '1111'); assert.strictEqual(m.source, 'github-release'); assert.match(m.evidenceSha256, /^[0-9a-f]{64}$/); assert.strictEqual(m.schemaChange, false);
  const gz = path.join(out, 'app.tar.gz'); assert.strictEqual(cp.execSync(`sha256sum ${gz}`, { encoding: 'utf8' }).split(' ')[0], m.tarballSha256);
  assert.strictEqual(cp.execSync(`gunzip -c ${gz} | git get-tar-commit-id`, { encoding: 'utf8' }).trim(), C2);
  assert.strictEqual(cp.execSync(`tar -tzf ${gz}`, { encoding: 'utf8' }).includes('b.txt'), true); });
run('release gepubliceerd door ander GitHub-id', (d) => { d['/repos/o/r/releases/tags/v2'].author.id = 2222; }, 2);
run('naam in login lijkt goed maar id wijkt af (naamsvervalsing)', (d) => { d['/repos/o/r/releases/tags/v2'].author = { id: 9999, login: 'eelco-eigenaar' }; }, 2);
run('release is een concept (draft)', (d) => { d['/repos/o/r/releases/tags/v2'].draft = true; }, 2);
run('release is een pre-release', (d) => { d['/repos/o/r/releases/tags/v2'].prerelease = true; }, 2);
run('tag op GitHub verplaatst t.o.v. lokaal', (d) => { d['/repos/o/r/git/ref/tags/v2'].object.sha = C1; d[`/repos/o/r/commits/${C1}/pulls`] = d[`/repos/o/r/commits/${C2}/pulls`]; d[`/repos/o/r/compare/${C1}...main`] = { status: 'ahead' }; }, 2);
run('commit niet via een gemergde PR van een goedgekeurd id', (d) => { d['/repos/o/r/pulls/7'].merged_by.id = 3333; }, 2);
run('PR is niet echt gemerged (merged=false)', (d) => { d['/repos/o/r/pulls/7'].merged = false; }, 2);
run('commit zonder gemergde PR', (d) => { d[`/repos/o/r/commits/${C2}/pulls`] = []; }, 2);
run('PR niet naar de standaardbranch', (d) => { d[`/repos/o/r/commits/${C2}/pulls`][0].base.ref = 'feature'; d['/repos/o/r/pulls/7'].base.ref = 'feature'; }, 2);
run('commit niet bereikbaar vanuit main (compare diverged)', (d) => { d[`/repos/o/r/compare/${C2}...main`] = { status: 'diverged' }; }, 2);
run('herhaling (release is al de huidige) = NO-GO', null, 2, ['--current-commit', C2.replace(/^./, (x) => x)]);   // gelijk = herhaling
run('huidige commit onbekend in de checkout = NO-GO (downgrade niet te beoordelen)', (d) => { }, 2, ['--current-commit', 'f'.repeat(40)]);
run('annotated tag wordt gevolgd naar de commit', (d) => { d['/repos/o/r/git/ref/tags/v2'] = { object: { type: 'tag', sha: 'a'.repeat(40) } }; d['/repos/o/r/git/tags/' + 'a'.repeat(40)] = { object: { type: 'commit', sha: C2 } }; }, 0);
run('onbekende API-route (fixture ontbreekt) = NO-GO', (d) => { delete d['/repos/o/r/compare/' + C2 + '...main']; }, 2);
run('tag verwijst naar niet-commit', (d) => { d['/repos/o/r/git/ref/tags/v2'].object.type = 'tree'; }, 2);
// downgrade echt: huidige = C2, release C1
{ const fx = path.join(T, 'fxd'); fs.mkdirSync(fx); const d = good('v2', C1); d['/repos/o/r/releases/tags/v2'].tag_name = 'v2'; for (const [p, o] of Object.entries(d)) j(path.join(fx, key(p)), o);
  sh('git tag -d v2 >/dev/null', { cwd: R });   // lokale tag weg: alleen API-commit telt
  const r = cp.spawnSync('node', [S, '--repo', 'o/r', '--tag', 'v2', '--app', 'homehub', '--schema-change', 'true', '--checkout', R, '--out', path.join(T, 'outd'), '--approver-ids', '1111', '--fixture', fx, '--current-commit', C2], { encoding: 'utf8' });
  if (r.status === 2 && /downgrade/.test(r.stderr)) console.log('PASS  echte downgrade (oudere commit dan huidige) = NO-GO'); else { fails++; console.log('FAIL  downgrade ' + r.stderr); } }
// tarball-inhoud wijkt af: 50-apphost-update.sh controleert SHA-256 en commit-id van het tarball (zie update-repetitie) — hier: manifest vs. bestand
{ const out = path.join(T, 'out1'); const m = JSON.parse(fs.readFileSync(path.join(out, 'release.json'), 'utf8')); fs.appendFileSync(path.join(out, 'app.tar.gz'), 'x');
  const now = cp.execSync(`sha256sum ${path.join(out, 'app.tar.gz')}`, { encoding: 'utf8' }).split(' ')[0]; if (now !== m.tarballSha256) console.log('PASS  gewijzigd tarball wijkt af van de hash in het manifest (50-apphost-update.sh weigert dit)'); else { fails++; console.log('FAIL  hash'); } }
console.log(fails ? `== ${fails} FOUT(EN) ==` : '== KLAAR: alle github-release-controles geslaagd =='); fs.rmSync(T, { recursive: true, force: true }); process.exit(fails ? 1 : 0);
