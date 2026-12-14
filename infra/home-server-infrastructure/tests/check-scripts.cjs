// Statische controle van de infra-scripts. Voert niets uit op hardware.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const root = path.join(__dirname, '..');
let fail = 0;
const bad = (m) => { console.log('FOUT: ' + m); fail++; };
const ok = (m) => console.log('OK:   ' + m);
const sh = fs.readdirSync(path.join(root, 'scripts')).filter(f => f.endsWith('.sh')).map(f => path.join(root, 'scripts', f));
sh.push(...fs.readdirSync(path.join(root, 'scripts/lib')).filter(f => f.endsWith('.sh')).map(f => path.join(root, 'scripts/lib', f)));
const forbidden = [/\bmkfs(\.\w+)?\b/, /\bwipefs\b/, /\bsgdisk\b/, /\bsfdisk\b/, /\bparted\b/, /\bdd\s+if=/, /qm\s+destroy/, /pct\s+destroy/, /rm\s+-rf\s+\/(\s|$)/, /zpool\s+(create|destroy)/, /\bgdisk\b/];
const secrets = [/ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /sk-[A-Za-z0-9]{20,}/, /(password|passwd|token)\s*=\s*["'][^"'$ ][^"']{5,}["']/i];
for (const f of sh) {
  const n = path.basename(f), t = fs.readFileSync(f, 'utf8');
  const r = cp.spawnSync('bash', ['-n', f]);
  r.status === 0 ? ok(n + ' syntax') : bad(n + ' syntax: ' + r.stderr);
  for (const re of forbidden) {
    // regels die alleen documenteren/waarschuwen (comment, log/echo) zijn toegestaan
    const hit = t.split('\n').filter(l => re.test(l) && !/^\s*#/.test(l) && !/^Rollback:/.test(l) &&!/\b(log|warn|bad|ok|echo|die|nogo)\b/.test(l));
    if (hit.length) bad(n + ' verboden patroon ' + re + ': ' + hit[0].trim());
  }
  for (const re of secrets) if (re.test(t)) bad(n + ' mogelijk geheim: ' + re);
}
for (const f of sh.filter(f => /\/0[3-9]-|\/1[0-3]-/.test(f))) {
  const n = path.basename(f), t = fs.readFileSync(f, 'utf8');
  if (!/lib\/common\.sh/.test(t)) bad(n + ' gebruikt common.sh niet');
}
const mut = ['04-proxmox-setup.sh','05-homeassistant-vm.sh','06-development-vm.sh','07-development-bootstrap.sh','08-ai-tools-setup.sh','09-remote-access-setup.sh','13-backup-restore-validation.sh'];
for (const n of mut) { const t = fs.readFileSync(path.join(root,'scripts',n),'utf8'); /APPLY|run |run_sh|mode_banner/.test(t) ? ok(n + ' dry-run mechanisme') : bad(n + ' mist dry-run'); }
const common = fs.readFileSync(path.join(root,'scripts/lib/common.sh'),'utf8');
/APPLY=0/.test(common) ? ok('dry-run is standaard') : bad('dry-run niet standaard');
/set -Eeuo pipefail/.test(common) ? ok('strikte shell-modus') : bad('geen set -Eeuo pipefail');
for (const f of ['config/claude-managed-settings.json','config/tailscale-acl.example.json']) {
  try { JSON.parse(fs.readFileSync(path.join(root,f),'utf8').replace(/^\s*\/\/.*$/gm,'')); ok(f + ' JSON'); } catch (e) { bad(f + ' JSON: ' + e.message); }
}
const y = cp.spawnSync('python3', ['-c', "import yaml,sys;yaml.safe_load(open(sys.argv[1]))", path.join(root,'cloud-init/user-data.yaml')]);
y.status === 0 ? ok('cloud-init YAML') : bad('cloud-init YAML');
for (const d of fs.readdirSync(path.join(root,'docs')).filter(f=>f.endsWith('.md'))) {
  const t = fs.readFileSync(path.join(root,'docs',d),'utf8');
  if (/(ghp_|github_pat_|-----BEGIN)/.test(t)) bad(d + ' bevat geheim');
}
for (const f of fs.readdirSync(path.join(root,'scripts')).filter(f=>f.endsWith('.ps1'))) {
  const t = fs.readFileSync(path.join(root,'scripts',f),'utf8');
  /Remove-Item|Format-Volume|Clear-Disk|Remove-Partition|Initialize-Disk/i.test(t) ? bad(f + ' destructieve cmdlet') : ok(f + ' geen destructieve cmdlets');
}
console.log(fail ? `\n${fail} FOUT(EN)` : '\nALLES OK'); process.exit(fail ? 1 : 0);
