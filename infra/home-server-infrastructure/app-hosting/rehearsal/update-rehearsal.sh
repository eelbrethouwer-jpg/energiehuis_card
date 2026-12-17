#!/usr/bin/env bash
# Repetitie van de updateketen (50-apphost-update.sh) voor Familie planner of HomeHub met een echte oude en nieuwe versie, GESIMULEERDE gegevens, en ECHTE gescheiden serviceaccounts
# (planner / homehub, nologin; services draaien via setpriv als die gebruiker). In een tijdelijke map; geen systemd, geen netwerk buiten loopback, geen productie.
#   ./update-rehearsal.sh familyplanner|homehub <checkout> <oude-commit> <nieuwe-commit>
set -Eeuo pipefail
APP="$1"; REPO="$2"; OLDC="$3"; NEWC="$4"
HERE="$(cd "$(dirname "$0")/.." && pwd)"; S="$HERE/scripts"; NODE="$(command -v node)"
R="$(mktemp -d)"; chmod 755 "$R"; O="$R/out"; mkdir -p "$O"; chmod 1777 "$O"
trap 'for p in "$R"/*.pid; do [ -f "$p" ] && kill "$(cat "$p")" 2>/dev/null || true; done; jobs -p | xargs -r kill 2>/dev/null || true' EXIT
pass(){ echo "PASS  $*"; }; failx(){ echo "FAIL  $*"; exit 1; }
expect_exit(){ local want="$1"; shift; set +e; "$@" >"$R/out.txt" 2>&1; local rc=$?; set -e; [ "$rc" = "$want" ] || { cat "$R/out.txt"; failx "verwacht exit $want, kreeg $rc: $*"; }; }
wait_http(){ for _ in $(seq 1 80); do curl -fsS -m 2 -o /dev/null "$1" 2>/dev/null && return 0; sleep 0.25; done; return 1; }
case "$APP" in
  familyplanner) SU=planner; ENTRY=server/index.ts; PORT=13301; DATAV=FAMILY_HUB_DB; DBN=family-hub.db; HURL="http://127.0.0.1:$PORT/api/status"; PFX=FP;;
  homehub) SU=homehub; ENTRY=core/src/main.ts; PORT=13302; DATAV=HOMEHUB_DB; DBN=homehub.db; HURL="http://127.0.0.1:$PORT/api/v1/health"; PFX=HH;;
  *) failx "app?";;
esac
id "$SU" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "$SU"
BASEA="$R/opt/app"; DATAD="$R/var/lib/app"; BK="$R/backups"; mkdir -p "$BASEA/releases" "$DATAD" "$R/etc" "$BK"
chmod 755 "$R/opt" "$BASEA" "$R/var" "$R/var/lib" "$R/etc"; chown "$SU:$SU" "$DATAD"; chmod 0750 "$DATAD"; chmod 0700 "$BK"
if [ "$APP" = familyplanner ]; then
  printf 'FAMILY_HUB_DB=%s\nPORT=%s\nHOST=127.0.0.1\n' "$DATAD/$DBN" "$PORT" > "$R/etc/app.env"
else
  printf 'HOMEHUB_DB=%s\nHOMEHUB_HOST=127.0.0.1\nHOMEHUB_PORT=%s\nHOMEHUB_ALLOWED_HOSTS=127.0.0.1:%s,localhost:%s\nHOMEHUB_ALLOWED_ORIGINS=http://127.0.0.1:%s\n' "$DATAD/$DBN" "$PORT" "$PORT" "$PORT" "$PORT" > "$R/etc/app.env"
fi
chmod 644 "$R/etc/app.env"
SVC="NODE_BIN=$NODE bash $HERE/rehearsal/svc.sh"
{ echo "${PFX}_APP_DIR=$BASEA"; echo "${PFX}_DATA_DIR=$DATAD"; echo "${PFX}_USER=$SU"; echo "NODE_BIN=$NODE"; echo "APPHOST_NO_SYSTEMCTL=1"; echo 'APPHOST_APPROVERS="eelco"'; echo "APPHOST_BACKUP_DIR=$BK"
  echo "${PFX}_PORT=$PORT"; echo "HEALTH_WAIT_S=10"; echo "APPHOST_RUNAS=\"setpriv --reuid=$SU --regid=$SU --init-groups --\""
  echo "APPHOST_START_CMD=\"$SVC start $BASEA $R/etc/app.env $R/app.pid $R/server.log $ENTRY $SU\""; echo "APPHOST_STOP_CMD=\"$SVC stop $BASEA $R/etc/app.env $R/app.pid $R/server.log $ENTRY $SU\""; } > "$R/cfg.env"
export HSI_CONFIG="$R/cfg.env" HSI_LOG_DIR="$R/log"
as_su(){ setpriv --reuid="$SU" --regid="$SU" --init-groups "$@"; }
start_app(){ bash -c "$SVC start $BASEA $R/etc/app.env $R/app.pid $R/server.log $ENTRY $SU"; wait_http "$HURL" || { tail -5 "$R/server.log"; failx "app start niet gezond"; }; }
stop_app(){ bash -c "$SVC stop $BASEA $R/etc/app.env $R/app.pid $R/server.log $ENTRY $SU"; }
mkarch(){ git -C "$REPO" archive --format=tar "$1" | gzip -n > "$2"; }
echo "== $APP: update/rollback-repetitie (Node $($NODE -v), echte accounts: $SU) =="
# oude release "geïnstalleerd" (zoals 42-apps-deploy.sh), eigendom root
mkarch "$OLDC" "$R/old.tgz"; mkdir -p "$BASEA/releases/$OLDC"; tar -xzf "$R/old.tgz" -C "$BASEA/releases/$OLDC"; chmod -R go-w "$BASEA/releases"; ln -sfn "$BASEA/releases/$OLDC" "$BASEA/current"
uv(){ as_su "$NODE" --no-warnings -e "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.argv[1],{readOnly:true});console.log(d.prepare('PRAGMA user_version').get().user_version)" "$DATAD/$DBN"; }
if [ "$APP" = familyplanner ]; then
  start_app; as_su "$NODE" "$HERE/rehearsal/fp-seed.mjs" seed "$PORT" "$O/before.json" >/dev/null; stop_app
  fingerprint(){ as_su "$NODE" "$HERE/rehearsal/fp-seed.mjs" fingerprint "$PORT" "$O/now.json" >/dev/null; python3 -c "import json;print(json.load(open('$O/now.json'))['fingerprint'])"; }
  start_app; BEFORE="$(fingerprint)"
else
  for u in "Papa:admin" "Mama:adult" "Linn:child"; do printf 'een-lang-simulatiewachtwoord-1\n' | ( cd "$BASEA/current" && as_su env HOMEHUB_DB="$DATAD/$DBN" "$NODE" --no-warnings core/src/cli.ts create-user --name "${u%%:*}" --role "${u##*:}" ) >/dev/null; done
  fingerprint(){ ( cd "$BASEA/current" && as_su env HOMEHUB_DB="$DATAD/$DBN" "$NODE" --no-warnings core/src/cli.ts list-users </dev/null ) | sed 's/[0-9T:.Z-]\{10,\}//g' | sha256sum | cut -d' ' -f1; }
  start_app; BEFORE="$(fingerprint)"
fi
UV0="$(uv)"; pass "uitgangssituatie: oude versie draait als $SU met gesimuleerde gegevens (schema $UV0)"
[ "$(stat -c '%U:%G %a' "$DATAD/$DBN")" = "$SU:$SU 600" ] && pass "database heeft eigenaar $SU:$SU en modus 0600"
OTHER=$([ "$SU" = planner ] && echo homehub || echo planner); id "$OTHER" >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin "$OTHER"
setpriv --reuid="$OTHER" --regid="$OTHER" --init-groups test -r "$DATAD/$DBN" 2>/dev/null && failx "andere serviceaccount ($OTHER) kan de database lezen" || pass "gescheiden accounts: $OTHER kan de database van $SU niet lezen"
mkrel(){ mkdir -p "$1"; cp "$2" "$1/app.tar.gz"; local sha commit; sha="$(sha256sum "$1/app.tar.gz" | cut -d' ' -f1)"; commit="${5:-$(gunzip -c "$2" 2>/dev/null | git get-tar-commit-id || true)}"
  printf '{"app":"%s","version":"test","tag":"vtest","commit":"%s","tarball":"app.tar.gz","tarballSha256":"%s","schemaChange":%s,"approvedBy":"%s"}\n' "$APP" "$commit" "$sha" "$3" "$4" > "$1/release.json"; }
U(){ local rd="$1" by="${2:-eelco}"; shift 2; bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$rd" --approved-by "$by" "$@"; }
mkbroken(){ # $1=naam $2=inhoud van het ingangsbestand $3=nep-commit $4=schemaChange [$5=extra bestand]
  local d="$R/bk-$1"; rm -rf "$d"; mkdir -p "$d"; tar -xzf "$R/old.tgz" -C "$d"; printf '%s\n' "$2" > "$d/$ENTRY"; [ -n "${5:-}" ] && : > "$d/$5"
  tar -czf "$R/bk-$1.tgz" -C "$d" .; mkrel "$R/rel-$1" "$R/bk-$1.tgz" "$4" eelco "$3"; }
# --- 1. dry-run en goede update ---
mkarch "$NEWC" "$R/new.tgz"; mkrel "$R/rel-ok" "$R/new.tgz" true eelco
CUR0="$(readlink "$BASEA/current")"; U "$R/rel-ok" eelco >"$R/dry.log" 2>&1; [ "$(readlink "$BASEA/current")" = "$CUR0" ] && pass "dry-run: controles geslaagd, niets gewijzigd"
U "$R/rel-ok" eelco --uitvoeren >"$R/up1.log" 2>&1 || { cat "$R/up1.log"; failx "goede update mislukt"; }
[ "$(readlink "$BASEA/current")" = "$BASEA/releases/$NEWC" ] && pass "update geslaagd: aanwijzer op de nieuwe release"
[ "$(fingerprint)" = "$BEFORE" ] && pass "gegevens identiek na de update"
[ "$(stat -c '%U:%G %a' "$DATAD/$DBN")" = "$SU:$SU 600" ] && pass "na de update: database nog steeds $SU:$SU 0600"
UV1="$(uv)"; [ "$APP" = homehub ] && { [ "$UV1" -gt "$UV0" ] && pass "echte schemamigratie uitgevoerd: user_version $UV0 → $UV1" || failx "geen schemawijziging tussen de gekozen versies"; }
ls "$BK/pre-update"/*.db >/dev/null && [ "$(stat -c '%a' "$(ls -1t "$BK/pre-update"/*.db | head -1)")" = 600 ] && pass "koude back-up vooraf gemaakt (0600)"
[ ! -e "$DATAD/.update-tmp" ] && pass "tijdelijke back-upmap opgeruimd"
grep -q '"event":"success"' "$R/log/update.log" && [ "$(grep '^stage=' "$BASEA/update.state" | cut -d= -f2)" = done ] && pass "gelogd; statusbestand = done"
# --- 2. weigeringen zonder wijziging ---
CUR1="$(readlink "$BASEA/current")"
cp -r "$R/rel-ok" "$R/rel-badsha"; echo x >> "$R/rel-badsha/app.tar.gz"; expect_exit 2 bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$R/rel-badsha" --approved-by eelco --uitvoeren; pass "verkeerde SHA-256 = NO-GO"
mkrel "$R/rel-other" "$R/old.tgz" false eelco; expect_exit 2 bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$R/rel-other" --approved-by mallory --uitvoeren; pass "niet-bevoegde goedkeurder = NO-GO"
# GitHub-bewijs: met APPHOST_APPROVER_IDS is een naam in een JSON niet genoeg
expect_exit 2 env APPHOST_APPROVER_IDS="1111" bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$R/rel-other" --approved-by eelco --uitvoeren; pass "met APPHOST_APPROVER_IDS: release.json zonder GitHub-bewijs (source/approvedById) = NO-GO"
cp -r "$R/rel-other" "$R/rel-gh"; python3 - "$R/rel-gh/release.json" <<'PY2'
import json,sys; p=sys.argv[1]; m=json.load(open(p)); m.update(source="github-release",approvedById="9999",evidenceSha256="a"*64); json.dump(m,open(p,"w"))
PY2
expect_exit 2 env APPHOST_APPROVER_IDS="1111" bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$R/rel-gh" --approved-by eelco --uitvoeren; pass "met APPHOST_APPROVER_IDS: onbekend GitHub-id = NO-GO"
sed -i 's/"approvedById": *"9999"/"approvedById":"1111"/' "$R/rel-gh/release.json"
env APPHOST_APPROVER_IDS="1111" bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$R/rel-gh" --approved-by eelco >/dev/null 2>&1 && pass "met APPHOST_APPROVER_IDS: release met geldig GitHub-bewijs passeert de dry-run"
[ "$(readlink "$BASEA/current")" = "$CUR1" ] && pass "installatie ongewijzigd na weigeringen"
# --- 3. directe systemd-achtige startfout (start geeft direct een foutcode) ---
mkbroken startfail 'console.log("nooit bereikt");' "3333333333333333333333333333333333333333" false .fail-start
set +e; U "$R/rel-startfail" eelco --uitvoeren >"$R/up2.log" 2>&1; RC=$?; set -e
[ "$RC" = 1 ] && pass "directe startfout: update meldt falen (exit 1)" || { cat "$R/up2.log"; failx "exit $RC"; }
[ "$(readlink "$BASEA/current")" = "$CUR1" ] && wait_http "$HURL" && pass "rollback na startfout: oude release draait weer en is gezond"
[ "$(fingerprint)" = "$BEFORE" ] && pass "gegevens identiek na rollback (startfout)"
# --- 4. crashende release + continu schrijvende gebruiker (geen verlies tussen back-up en stop) ---
mkbroken crash 'throw new Error("simulatie: kapotte release");' "1111111111111111111111111111111111111111" false
if [ "$APP" = familyplanner ]; then as_su "$NODE" "$HERE/rehearsal/fp-writer.mjs" "$PORT" "$O/acked.json" & WPID=$!; sleep 1; fi
set +e; U "$R/rel-crash" eelco --uitvoeren >"$R/up3.log" 2>&1; RC=$?; set -e
[ "$RC" = 1 ] && pass "crashende release: update meldt falen" || { cat "$R/up3.log"; failx "exit $RC"; }
wait_http "$HURL" && pass "rollback na crash: oude versie gezond"
if [ "$APP" = familyplanner ]; then sleep 1; kill -TERM "$WPID" 2>/dev/null || true; wait "$WPID" 2>/dev/null || true
  as_su "$NODE" "$HERE/rehearsal/fp-seed.mjs" fingerprint "$PORT" "$O/after.json" >/dev/null
  python3 - "$O/acked.json" "$O/after.json" <<'PY' && pass "alle bevestigde schrijfacties van de gebruiker zijn behouden na rollback (geen verlies tussen back-up en stop)" || failx "bevestigde schrijfacties verloren"
import json,sys
acked=json.load(open(sys.argv[1]));snap=json.load(open(sys.argv[2]))['snap']
names={i['name'] for l in snap['lists'] for i in l['items']}
missing=[a for a in acked if a not in names]
print(f"bevestigd: {len(acked)}, ontbrekend: {len(missing)}")
sys.exit(1 if missing else 0)
PY
fi
[ "$(stat -c '%U:%G %a' "$DATAD/$DBN")" = "$SU:$SU 600" ] && pass "na rollback: database $SU:$SU 0600 (eigenaar/rechten van de echte serviceaccount)"
if [ -f "$DATAD/$DBN.secret" ]; then [ "$(stat -c '%U:%G %a' "$DATAD/$DBN.secret")" = "$SU:$SU 600" ] && pass "versleutelingssleutel: $SU:$SU 0600 en onaangeroerd"; fi
FP2="$(fingerprint)"; [ "$APP" = homehub ] && { [ "$FP2" = "$BEFORE" ] || failx "HomeHub-gegevens veranderd"; }
# --- 5. release die de database beschadigt (mislukte migratie) ---
mkbroken dbcorrupt "import {writeFileSync} from 'node:fs'; writeFileSync(process.env.$DATAV, 'GEBROKEN-BESTAND'); throw new Error('simulatie: migratie mislukt');" "2222222222222222222222222222222222222222" true
BEFORE2="$(fingerprint)"
set +e; U "$R/rel-dbcorrupt" eelco --uitvoeren >"$R/up4.log" 2>&1; RC=$?; set -e
[ "$RC" = 1 ] && pass "database-beschadigende release: update meldt falen" || { cat "$R/up4.log"; failx "exit $RC"; }
wait_http "$HURL" && [ "$(fingerprint)" = "$BEFORE2" ] && pass "database teruggezet uit de koude back-up; gegevens identiek"
[ "$(stat -c '%U:%G %a' "$DATAD/$DBN")" = "$SU:$SU 600" ] && pass "teruggezette database: $SU:$SU 0600, geen root-eigendom"
ls "$DATAD" | grep -qE 'rollback.tmp' && failx "tijdelijk rollbackbestand achtergebleven" || pass "geen tijdelijke bestanden achtergebleven in de datamap"
# --- 6. onderbreking: SIGTERM tijdens de healthcheck ---
mkbroken hang "setInterval(()=>{},1000);" "4444444444444444444444444444444444444444" false
HEALTH_WAIT_S=40 bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$R/rel-hang" --approved-by eelco --uitvoeren >"$R/up5.log" 2>&1 & UPID=$!
sleep 6; kill -TERM "$UPID"; set +e; wait "$UPID"; RC5=$?; set -e
[ "$RC5" = 1 ] && pass "SIGTERM tijdens de update: gecontroleerd herstel (exit 1)" || { tail "$R/up5.log"; failx "exit $RC5"; }
wait_http "$HURL" && [ "$(readlink "$BASEA/current")" = "$CUR1" ] && pass "na SIGTERM: oude release draait gezond, aanwijzer terug"
# --- 7. crash van het updatescript zelf (SIGKILL) → --recover ---
mkbroken hang2 "setInterval(()=>{},1000);" "5555555555555555555555555555555555555555" false
HEALTH_WAIT_S=40 bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$R/rel-hang2" --approved-by eelco --uitvoeren >"$R/up6.log" 2>&1 & KP=$!
sleep 6; kill -KILL "$KP"; wait "$KP" 2>/dev/null || true
[ "$(grep '^stage=' "$BASEA/update.state" | cut -d= -f2)" = started ] && pass "na SIGKILL staat het statusbestand op 'started' (onvolledige update zichtbaar)"
expect_exit 2 bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$R/rel-ok" --approved-by eelco --uitvoeren; pass "nieuwe update wordt geweigerd zolang de vorige onvolledig is"
bash "$S/50-apphost-update.sh" --app "$APP" --recover --uitvoeren >"$R/rec.log" 2>&1 || { cat "$R/rec.log"; failx "--recover mislukt"; }
wait_http "$HURL" && [ "$(readlink "$BASEA/current")" = "$CUR1" ] && [ "$(fingerprint)" = "$BEFORE2" ] && pass "--recover: oude release gezond, aanwijzer terug, gegevens identiek"
# --- 8. mislukte rollback ---
mkbroken crash2 'throw new Error("simulatie");' "6666666666666666666666666666666666666666" false
echo "$CUR1" > "$R/app.pid.failstart"   # start van de VORIGE release faalt ook (zoals een kapotte omgeving)
set +e; U "$R/rel-crash2" eelco --uitvoeren >"$R/up7.log" 2>&1; RC=$?; set -e
[ "$RC" = 3 ] && pass "mislukte rollback: exit 3 (handmatig ingrijpen)" || { tail "$R/up7.log"; failx "exit $RC"; }
[ "$(grep '^stage=' "$BASEA/update.state" | cut -d= -f2)" = ROLLBACK_FAILED ] && grep -q rollback_failed "$R/log/update.log" && pass "statusbestand ROLLBACK_FAILED en gelogd"
expect_exit 2 bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$R/rel-ok" --approved-by eelco --uitvoeren; pass "na een mislukte rollback worden nieuwe updates geweigerd"
rm -f "$R/app.pid.failstart"; bash "$S/50-apphost-update.sh" --app "$APP" --recover --uitvoeren >"$R/rec2.log" 2>&1 || { tail "$R/rec2.log"; failx "tweede --recover mislukt"; }
wait_http "$HURL" && [ "$(fingerprint)" = "$BEFORE2" ] && pass "na herstel van de omgeving: --recover brengt de oude release gezond terug"
# --- 9. gelijktijdigheid ---
( exec 9>"$BASEA/.update.lock"; flock 9; sleep 4 ) & LK=$!; sleep 0.5
expect_exit 2 bash "$S/50-apphost-update.sh" --app "$APP" --release-dir "$R/rel-ok" --approved-by eelco --uitvoeren; wait $LK; pass "gelijktijdige update geweigerd (lock)"
echo "== KLAAR $APP: alle controles geslaagd (tijdelijke map $R) =="
