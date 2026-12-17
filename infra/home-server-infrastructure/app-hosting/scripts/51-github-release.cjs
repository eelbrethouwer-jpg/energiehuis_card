#!/usr/bin/env node
'use strict';
// 51 — Bindt een Updatecentrum-goedkeuring VERIFIEERBAAR aan een exacte release en exacte software-inhoud (geen afhankelijkheden).
// Gebruik (op de app-hosting-VM, als root):
//   node 51-github-release.cjs --repo <eigenaar/naam> --tag <tag> --app familyplanner|homehub --schema-change true|false \
//        --checkout <lokale git-clone> --out <nieuwe-map> --approver-ids "<numeriek GitHub-id> ..." [--current-commit <sha>] [--token-file <pad 0600> | --use-gh] [--fixture <map>]
// Wat wordt gecontroleerd (alle voorwaarden, anders NO-GO exit 2; niets wordt dan geschreven):
//  1. GitHub-release bestaat, is geen concept en geen pre-release, en is GEPUBLICEERD door een gebruiker met een numeriek id in --approver-ids (de goedkeuring = het publiceren van de release door Eelco; id's zijn onveranderlijk, inlognamen niet).
//  2. De tag verwijst (ook via een geannoteerde tag) naar commit C; C staat in de lokale checkout; de tag is niet verplaatst t.o.v. de API (API-commit == lokale tag-resolutie, als de tag lokaal bestaat).
//  3. C is via een GEMERGDE pull request in de standaardbranch gekomen en die PR is gemerged door een goedgekeurd id, en C is bereikbaar vanuit de standaardbranch (API 'compare' + lokale `git merge-base --is-ancestor`).
//  4. Geen downgrade/herhaling: C is niet gelijk aan of een voorganger van --current-commit.
//  5. De software-inhoud wordt LOKAAL gebouwd uit C (`git archive`, geen GitHub-bronarchieven die van buiten kunnen komen); de SHA-256 daarvan komt in release.json, samen met een hash van al het API-bewijs.
// Het resultaat (release.json + app.tar.gz, map 0755 root) wordt door 50-apphost-update.sh alleen geaccepteerd als APPHOST_APPROVER_IDS is gezet. Alleen leestoegang tot de GitHub-API is nodig (fine-grained token: Contents+Pull requests read-only);
// het token staat in een 0600-bestand dat NIET in git of logs komt. Opmerking: een geforceerde tag-verplaatsing of een gecompromitteerd GitHub-account met merge/release-rechten wordt hierdoor niet voorkomen
// (daarvoor: beschermde branch/tag-regels en optioneel ondertekende tags — apart besluit, zie docs/UPDATEKETEN.md).
const fs = require('node:fs'), path = require('node:path'), https = require('node:https'), cp = require('node:child_process'), crypto = require('node:crypto');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const nogo = (m) => { console.error('NO-GO  ' + m); process.exit(2); };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const REPO = arg('repo'), TAG = arg('tag'), APP = arg('app'), SCHEMA = arg('schema-change'), CHECKOUT = arg('checkout'), OUT = arg('out');
const IDS = (arg('approver-ids', '') || '').split(/\s+/).filter(Boolean), CURRENT = arg('current-commit'), FIXTURE = arg('fixture'), USE_GH = process.argv.includes('--use-gh'), TOKEN_FILE = arg('token-file');
if (!/^[\w.-]+\/[\w.-]+$/.test(REPO || '') || !/^[\w.+-]{1,80}$/.test(TAG || '') || !['familyplanner', 'homehub'].includes(APP) || !['true', 'false'].includes(SCHEMA) || !CHECKOUT || !OUT || !IDS.length || !IDS.every((i) => /^\d+$/.test(i))) {
  console.error('Ongeldige of ontbrekende argumenten (zie kop van dit bestand).'); process.exit(3);
}
const git = (...a) => cp.execFileSync('git', ['-C', CHECKOUT, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitOk = (...a) => { try { git(...a); return true; } catch { return false; } };
let token = null;
if (!FIXTURE && !USE_GH) {
  if (!TOKEN_FILE) nogo('--token-file vereist (read-only token, bestand 0600)');
  const st = fs.statSync(TOKEN_FILE); if ((st.mode & 0o077) !== 0) nogo('token-bestand moet modus 0600 hebben');
  token = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
}
const evidence = [];
async function api(p) {
  let body;
  if (FIXTURE) { const f = path.join(FIXTURE, p.replace(/[^A-Za-z0-9]+/g, '_') + '.json'); if (!fs.existsSync(f)) nogo('geen API-antwoord voor ' + p + ' (fixture ' + f + ')'); body = fs.readFileSync(f, 'utf8'); }
  else if (USE_GH) body = cp.execFileSync('gh', ['api', p], { encoding: 'utf8', maxBuffer: 1 << 28 });   // alternatief: de ingelogde GitHub-CLI (alleen leesverzoeken)
  else body = await new Promise((res, rej) => { const r = https.get({ host: 'api.github.com', path: p, headers: { 'user-agent': 'hsi-release-check', accept: 'application/vnd.github+json', authorization: 'Bearer ' + token, 'x-github-api-version': '2022-11-28' }, timeout: 20000 },
    (x) => { let d = ''; x.on('data', (c) => d += c); x.on('end', () => x.statusCode === 200 ? res(d) : rej(new Error('GitHub API ' + p + ' → HTTP ' + x.statusCode))); }); r.on('error', rej); r.on('timeout', () => r.destroy(new Error('time-out'))); });
  evidence.push({ path: p, sha256: sha(body) }); return JSON.parse(body);
}
(async () => {
  const rel = await api(`/repos/${REPO}/releases/tags/${TAG}`);
  if (rel.draft) nogo('release is een concept (draft): niet gepubliceerd');
  if (rel.prerelease) nogo('release is een pre-release: geen goedkeuring');
  if (rel.tag_name !== TAG) nogo('release hoort bij tag ' + rel.tag_name + ', niet ' + TAG);
  const aid = String(rel.author && rel.author.id);
  if (!IDS.includes(aid)) nogo(`release is gepubliceerd door GitHub-id ${aid}, niet door een goedgekeurd id`);
  if (!rel.published_at) nogo('release heeft geen publicatiemoment');
  const repo = await api(`/repos/${REPO}`); const MAIN = repo.default_branch; if (!MAIN) nogo('standaardbranch onbekend');
  let ref = await api(`/repos/${REPO}/git/ref/tags/${TAG}`), obj = ref.object;
  if (obj.type === 'tag') obj = (await api(`/repos/${REPO}/git/tags/${obj.sha}`)).object;
  if (obj.type !== 'commit') nogo('tag verwijst niet naar een commit');
  const C = obj.sha; if (!/^[0-9a-f]{40}$/.test(C)) nogo('ongeldige commit-SHA van de API');
  if (!gitOk('cat-file', '-e', C + '^{commit}')) nogo('commit ' + C + ' staat niet in de lokale checkout (eerst `git fetch --tags`)');
  const localTag = (() => { try { return git('rev-parse', TAG + '^{commit}'); } catch { return null; } })();
  if (localTag && localTag !== C) nogo(`tag ${TAG} verwijst lokaal naar ${localTag} maar op GitHub naar ${C}: tag is verplaatst`);
  const prs = await api(`/repos/${REPO}/commits/${C}/pulls`);
  // De lijst-API (/commits/{sha}/pulls) geeft GEEN merged_by (vastgesteld tegen de echte API): elke kandidaat-PR apart ophalen.
  const merged = [];
  for (const c of (Array.isArray(prs) ? prs : []).filter((p) => p.merged_at && p.base && p.base.ref === MAIN).slice(0, 10)) {
    const full = await api(`/repos/${REPO}/pulls/${c.number}`);
    if (full.merged && full.merged_by && IDS.includes(String(full.merged_by.id)) && full.base && full.base.ref === MAIN) merged.push({ number: c.number });
  }
  if (!merged.length) nogo(`commit ${C} is niet via een gemergde pull request in '${MAIN}' gekomen die door een goedgekeurd id is gemerged`);
  const cmp = await api(`/repos/${REPO}/compare/${C}...${MAIN}`); if (!['ahead', 'identical'].includes(cmp.status)) nogo(`commit ${C} is niet bereikbaar vanuit '${MAIN}' (compare: ${cmp.status})`);
  if (gitOk('rev-parse', '--verify', '-q', 'origin/' + MAIN) && !gitOk('merge-base', '--is-ancestor', C, 'origin/' + MAIN)) nogo(`commit ${C} is lokaal niet bereikbaar vanuit origin/${MAIN}`);
  if (CURRENT) { if (!/^[0-9a-f]{40}$/.test(CURRENT)) nogo('--current-commit moet een volledige SHA zijn'); if (!gitOk('cat-file', '-e', CURRENT + '^{commit}')) nogo('huidige commit onbekend in de checkout: downgrade niet te beoordelen'); if (C === CURRENT) nogo('herhaling: deze release is al de huidige'); if (gitOk('merge-base', '--is-ancestor', C, CURRENT)) nogo('downgrade: release is ouder dan de huidige versie'); }
  const tar = cp.execFileSync('git', ['-C', CHECKOUT, 'archive', '--format=tar', C], { maxBuffer: 1 << 30 });
  const gz = require('node:zlib').gzipSync(tar, { level: 9 });   // LET OP: tarheader met commit-id blijft behouden (git get-tar-commit-id)
  if (fs.existsSync(OUT)) nogo('uitvoermap bestaat al: ' + OUT);
  fs.mkdirSync(OUT, { mode: 0o755 }); fs.writeFileSync(path.join(OUT, 'app.tar.gz'), gz, { mode: 0o644 });
  const man = { app: APP, version: rel.name || TAG, tag: TAG, commit: C, tarball: 'app.tar.gz', tarballSha256: sha(gz), schemaChange: SCHEMA === 'true', source: 'github-release',
    approvedBy: rel.author.login, approvedById: aid, approvedAt: rel.published_at, mergedByPR: merged[0].number, evidenceSha256: sha(JSON.stringify(evidence)) };
  fs.writeFileSync(path.join(OUT, 'release.json'), JSON.stringify(man, null, 2) + '\n', { mode: 0o644 });
  fs.writeFileSync(path.join(OUT, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n', { mode: 0o644 });
  console.log(`OK  ${APP} ${TAG} commit ${C.slice(0, 12)} goedgekeurd door GitHub-id ${aid} (${rel.author.login}), PR #${merged[0].number}; tarball ${man.tarballSha256.slice(0, 12)}…  → ${OUT}`);
})().catch((e) => { console.error('FOUT  ' + e.message); process.exit(3); });
