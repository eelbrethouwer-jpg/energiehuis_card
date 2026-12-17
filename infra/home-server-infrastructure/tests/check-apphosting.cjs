// Statische controle van app-hosting/: syntaxis, dry-run-standaard, geen destructieve patronen of curl|sh, units/config parsebaar, geen geheimen.
const fs=require('fs'),path=require('path'),cp=require('child_process');
const root=path.join(__dirname,'..','app-hosting');let fail=0;const bad=m=>{console.log('FOUT: '+m);fail++;},ok=m=>console.log('OK:   '+m);
const sh=fs.readdirSync(path.join(root,'scripts')).filter(f=>f.endsWith('.sh')).concat(['../rehearsal/rehearsal.sh','../rehearsal/update-rehearsal.sh','../rehearsal/backup-preflight-test.sh']);
const forbidden=[/\bmkfs/,/\bwipefs\b/,/\bsgdisk\b/,/\bdd\s+if=/,/qm\s+destroy/,/rm\s+-rf\s+\/(\s|$)/,/(curl|wget)[^|\n]*\|\s*(ba)?sh\b/,/\bsudo\s+su\b/,/chmod\s+-R\s+777/,/DROP\s+TABLE/i];
const mutating=['60-external-backup.sh','50-apphost-update.sh','40-vm103-create.sh','41-vm103-bootstrap.sh','42-apps-deploy.sh','43-familyplanner-export.sh','44-familyplanner-import.sh','45-homehub-import.sh'];
for(const f of sh){const p=path.join(root,'scripts',f),t=fs.readFileSync(p,'utf8'),n=path.basename(f);
  cp.spawnSync('bash',['-n',p]).status===0?ok(n+' syntax'):bad(n+' syntax');
  for(const re of (n==='backup-preflight-test.sh'?[]:forbidden)){const hit=t.split('\n').filter(l=>re.test(l)&&!/^\s*#/.test(l)&&!/^(Gebruik|usage)/.test(l)&&!/Rollback:|`qm destroy/.test(l));if(hit.length)bad(n+' verboden patroon '+re+': '+hit[0].trim());}
  if(/(ghp_|github_pat_|sk-ant-|tskey-)[A-Za-z0-9_]{10,}/.test(t))bad(n+' mogelijk geheim');}
for(const n of mutating){const t=fs.readFileSync(path.join(root,'scripts',n),'utf8');/lib\/common\.sh/.test(t)&&/mode_banner/.test(t)?ok(n+' dry-run-standaard (common.sh)'):bad(n+' mist dry-run-mechanisme');}
const b60=fs.readFileSync(path.join(root,'scripts','60-external-backup.sh'),'utf8');
/UUID-mismatch/.test(b60)&&/is_mountpoint/.test(b60)&&/keep-all=1/.test(b60)&&!/--prune-backups "keep-last/.test(b60)?ok('60 verifieert schijf-UUID en PVE-opslag; verwijdert nooit zelf'):bad('60 mist schijf-/opslagverificatie of verwijdert zelf');
const u50=fs.readFileSync(path.join(root,'scripts','50-apphost-update.sh'),'utf8');
/--recover/.test(u50)&&/ROLLBACK_FAILED/.test(u50)&&/trap on_exit EXIT/.test(u50)&&/APPHOST_APPROVER_IDS/.test(u50)?ok('50 heeft herstelmodus, mislukte-rollbackstatus, exit-traps en GitHub-id-controle'):bad('50 mist herstelmechanisme');
['51-github-release.cjs','../rehearsal/github-release.test.cjs'].forEach(f=>{const p=path.join(root,'scripts',f);fs.existsSync(p)&&cp.spawnSync('node',['--check',p]).status===0?ok(f+' syntax'):bad(f+' ontbreekt of syntaxfout');});
const imp=fs.readFileSync(path.join(root,'scripts','44-familyplanner-import.sh'),'utf8');
/nogo "Doeldatabase bestaat al/.test(imp)?ok('44 weigert overschrijven'):bad('44 mist overschrijfbeveiliging');
/nogo "Geen versleutelingssleutel/.test(imp)?ok('44 eist sleutel'):bad('44 mist sleutelcontrole');
const imp2=fs.readFileSync(path.join(root,'scripts','45-homehub-import.sh'),'utf8');/nogo "Doeldatabase bestaat al/.test(imp2)?ok('45 weigert overschrijven'):bad('45 mist overschrijfbeveiliging');
for(const f of fs.readdirSync(path.join(root,'config')).filter(f=>/\.(service|timer)$/.test(f))){
  const t=fs.readFileSync(path.join(root,'config',f),'utf8');
  /^\[(Unit|Service|Timer)\]/m.test(t)?ok(f+' structuur'):bad(f+' structuur');
  if(/\.service$/.test(f)&&/Type=simple|ExecStart=/.test(t)&&/node/.test(t)){ /NoNewPrivileges=true/.test(t)&&/ProtectSystem=strict/.test(t)&&!/^MemoryDenyWriteExecute=(true|yes)/m.test(t)?ok(f+' hardening aanwezig, geen MemoryDenyWriteExecute (Node-JIT)'):bad(f+' hardening onvolledig'); }}
const caddy=fs.readFileSync(path.join(root,'config','Caddyfile'),'utf8');
/^\s*bind 127\.0\.0\.1/m.test(caddy)&&!/0\.0\.0\.0|:80\b|:443\b/.test(caddy)?ok('Caddyfile alleen loopback'):bad('Caddyfile niet alleen loopback');
const fp=fs.readFileSync(path.join(root,'config','familie-planner.env.example'),'utf8');/^HOST=127\.0\.0\.1/m.test(fp)?ok('planner luistert op loopback'):bad('planner niet op loopback');
console.log(fail?`\n${fail} FOUT(EN)`:'\nALLES OK');process.exit(fail?1:0);
