#!/usr/bin/env bash
# Repetitie van de updateketen (50-apphost-update.sh) met een echte oude en nieuwe versie van Familie planner en GESIMULEERDE gegevens, in een tijdelijke map.
#   ./update-rehearsal.sh <familie-planner-checkout> <oude-commit> <nieuwe-commit>
set -Eeuo pipefail
FPR="$1"; OLDC="$2"; NEWC="$3"
HERE="$(cd "$(dirname "$0")/.." && pwd)"; S="$HERE/scripts"; NODE="$(command -v node)"
R="$(mktemp -d)"; trap 'for p in "$R"/*.pid; do [ -f "$p" ] && kill "$(cat "$p")" 2>/dev/null || true; done' EXIT
pass(){ echo "PASS  $*"; }; failx(){ echo "FAIL  $*"; exit 1; }
expect_exit(){ local want="$1"; shift; set +e; "$@" >"$R/out.txt" 2>&1; local rc=$?; set -e; [ "$rc" = "$want" ] || { cat "$R/out.txt"; failx "verwacht exit $want, kreeg $rc"; }; }
wait_http(){ for _ in $(seq 1 60); do curl -fsS -m 2 -o /dev/null "$1" && return 0; sleep 0.5; done; failx "geen antwoord van $1"; }
mkarch(){ # $1=commit $2=uitvoer.tgz  (git archive: bevat het commit-id)
  git -C "$FPR" archive --format=tar --prefix= "$1" | gzip -n > "$2"; }
PORT=13201; BASEA="$R/opt/familie-planner"; DATAD="$R/var/lib/familie-planner"; mkdir -p "$BASEA/releases" "$DATAD" "$R/etc"
cat > "$R/etc/fp.env" <<ENV
FAMILY_HUB_DB=$DATAD/family-hub.db
PORT=$PORT
HOST=127.0.0.1
ENV
cat > "$R/cfg.env" <<ENV
FP_APP_DIR=$BASEA
FP_DATA_DIR=$DATAD
NODE_BIN=$NODE
APPHOST_NO_SYSTEMCTL=1
APPHOST_APPROVERS="eelco"
APPHOST_BACKUP_DIR=$R/backups
FP_PORT=$PORT
HEALTH_WAIT_S=12
APPHOST_START_CMD="NODE_BIN=$NODE bash $HERE/rehearsal/svc.sh start $BASEA $R/etc/fp.env $R/fp.pid $R/server.log"
APPHOST_STOP_CMD="bash $HERE/rehearsal/svc.sh stop $BASEA $R/etc/fp.env $R/fp.pid $R/server.log"
ENV
export HSI_CONFIG="$R/cfg.env" HSI_LOG_DIR="$R/log"
# oude release "installeren" (zoals 42-apps-deploy.sh) en vullen met gesimuleerde gegevens
mkarch "$OLDC" "$R/old.tgz"; mkdir -p "$BASEA/releases/$OLDC"; tar -xzf "$R/old.tgz" -C "$BASEA/releases/$OLDC"; ln -sfn "$BASEA/releases/$OLDC" "$BASEA/current"
NODE_BIN="$NODE" bash "$HERE/rehearsal/svc.sh" start "$BASEA" "$R/etc/fp.env" "$R/fp.pid" "$R/server.log"; wait_http "http://127.0.0.1:$PORT/api/status"
"$NODE" "$HERE/rehearsal/fp-seed.mjs" seed "$PORT" "$R/before.json" >/dev/null
bash "$HERE/rehearsal/svc.sh" stop "$BASEA" "$R/etc/fp.env" "$R/fp.pid" "$R/server.log"
BEFORE="$(python3 -c "import json;print(json.load(open('$R/before.json'))['fingerprint'])")"
start_app(){ NODE_BIN="$NODE" bash "$HERE/rehearsal/svc.sh" start "$BASEA" "$R/etc/fp.env" "$R/fp.pid" "$R/server.log"; wait_http "http://127.0.0.1:$PORT/api/status"; }
fingerprint(){ "$NODE" "$HERE/rehearsal/fp-seed.mjs" fingerprint "$PORT" "$R/now.json" >/dev/null; python3 -c "import json;print(json.load(open('$R/now.json'))['fingerprint'])"; }
start_app; [ "$(fingerprint)" = "$BEFORE" ] && pass "uitgangssituatie: oude versie draait met gesimuleerde gegevens"
mkrel(){ # $1=map $2=tarball $3=schemaChange $4=approvedBy
  mkdir -p "$1"; cp "$2" "$1/app.tar.gz"; local sha; sha="$(sha256sum "$1/app.tar.gz" | cut -d' ' -f1)"; local commit; commit="$(gunzip -c "$2" 2>/dev/null | git get-tar-commit-id || true)"
  printf '{"app":"familyplanner","version":"test","tag":"vtest","commit":"%s","tarball":"app.tar.gz","tarballSha256":"%s","schemaChange":%s,"approvedBy":"%s"}\n' "$commit" "$sha" "$3" "$4" > "$1/release.json"; }
U(){ bash "$S/50-apphost-update.sh" --app familyplanner --release-dir "$1" --approved-by "${2:-eelco}" "${@:3}"; }
# --- 1. goede update ---
mkarch "$NEWC" "$R/new.tgz"; mkrel "$R/rel-ok" "$R/new.tgz" false eelco
CUR0="$(readlink "$BASEA/current")"
U "$R/rel-ok" eelco >"$R/dry.log" 2>&1; [ "$(readlink "$BASEA/current")" = "$CUR0" ] && pass "dry-run: alle controles geslaagd, niets gewijzigd"
U "$R/rel-ok" eelco --uitvoeren >"$R/up1.log" 2>&1 || { cat "$R/up1.log"; failx "goede update mislukt"; }
[ "$(readlink "$BASEA/current")" = "$BASEA/releases/$NEWC" ] && pass "update geslaagd: aanwijzer wijst naar de nieuwe release"
[ "$(fingerprint)" = "$BEFORE" ] && pass "gegevens identiek na de update (leden, boodschappen, taken)"
ls "$R/backups/pre-update"/familyplanner-*.db >/dev/null && pass "back-up vooraf gemaakt"
grep -q '"event":"success"' "$R/log/update.log" && pass "update gelogd (JSON-regels)"
[ -f "$BASEA/last-update.json" ] && pass "last-update.json geschreven"
# --- 2. weigeringen zonder wijziging ---
CUR1="$(readlink "$BASEA/current")"
cp -r "$R/rel-ok" "$R/rel-badsha"; echo x >> "$R/rel-badsha/app.tar.gz"; expect_exit 2 env bash "$S/50-apphost-update.sh" --app familyplanner --release-dir "$R/rel-badsha" --approved-by eelco --uitvoeren; pass "verkeerde SHA-256 = NO-GO"
mkrel "$R/rel-other" "$R/old.tgz" false eelco; expect_exit 2 env bash "$S/50-apphost-update.sh" --app familyplanner --release-dir "$R/rel-other" --approved-by mallory --uitvoeren; pass "niet-bevoegde goedkeurder = NO-GO"
mkrel "$R/rel-mism" "$R/old.tgz" false anders; expect_exit 2 env bash "$S/50-apphost-update.sh" --app familyplanner --release-dir "$R/rel-mism" --approved-by eelco --uitvoeren; pass "manifest goedgekeurd door een ander dan de opgegeven goedkeurder = NO-GO"
cp -r "$R/rel-other" "$R/rel-id"; python3 - "$R/rel-id/release.json" <<'PY'
import json,sys;p=sys.argv[1];j=json.load(open(p));j['commit']='0'*40;json.dump(j,open(p,'w'))
PY
expect_exit 2 env bash "$S/50-apphost-update.sh" --app familyplanner --release-dir "$R/rel-id" --approved-by eelco --uitvoeren; pass "commit-id in manifest ≠ commit-id in tarball = NO-GO"
python3 - "$R/rel-other/release.json" <<'PY'
import json,sys;p=sys.argv[1];j=json.load(open(p));del j['schemaChange'];json.dump(j,open(p,'w'))
PY
expect_exit 2 env bash "$S/50-apphost-update.sh" --app familyplanner --release-dir "$R/rel-other" --approved-by eelco --uitvoeren; pass "ontbrekende schemaChange (geen aanname) = NO-GO"
[ "$(readlink "$BASEA/current")" = "$CUR1" ] && pass "na de weigeringen is de installatie ongewijzigd"
# --- 3. kapotte release: start mislukt → rollback ---
mkbroken(){ # $1=naam $2=inhoud server/index.ts
  local d="$R/broken-$1"; rm -rf "$d"; mkdir -p "$d/x"; tar -xzf "$R/old.tgz" -C "$d/x"; printf '%s\n' "$2" > "$d/x/server/index.ts"
  # commit-id behouden: nieuw tarball met git archive-header is niet mogelijk zonder commit; daarom zonder id (alleen SHA-256)
  tar -czf "$R/broken-$1.tgz" -C "$d/x" . ; mkdir -p "$R/rel-broken-$1"; cp "$R/broken-$1.tgz" "$R/rel-broken-$1/app.tar.gz"
  local sha; sha="$(sha256sum "$R/rel-broken-$1/app.tar.gz" | cut -d' ' -f1)"
  printf '{"app":"familyplanner","version":"kapot","tag":"vkapot","commit":"%s","tarball":"app.tar.gz","tarballSha256":"%s","schemaChange":%s,"approvedBy":"eelco"}\n' "$3" "$sha" "$4" > "$R/rel-broken-$1/release.json"; }
mkbroken crash 'throw new Error("simulatie: kapotte release");' "1111111111111111111111111111111111111111" false
CUR2="$(readlink "$BASEA/current")"
set +e; U "$R/rel-broken-crash" eelco --uitvoeren >"$R/up2.log" 2>&1; RC=$?; set -e
[ "$RC" = 1 ] && pass "kapotte release: update meldt falen (exit 1)" || { cat "$R/up2.log"; failx "verwacht exit 1, kreeg $RC"; }
[ "$(readlink "$BASEA/current")" = "$CUR2" ] && pass "rollback: aanwijzer staat weer op de vorige release"
wait_http "http://127.0.0.1:$PORT/api/status" && pass "rollback: vorige versie draait weer en is gezond"
[ "$(fingerprint)" = "$BEFORE" ] && pass "rollback: gegevens identiek"
grep -q rollback_ok "$R/log/update.log" && pass "rollback gelogd"
# --- 4. kapotte release die de database beschadigt (mislukte migratie) → database uit back-up terug ---
mkbroken dbcorrupt 'import {writeFileSync} from "node:fs"; writeFileSync(process.env.FAMILY_HUB_DB, "GEBROKEN-BESTAND"); throw new Error("simulatie: migratie mislukt");' "2222222222222222222222222222222222222222" true
set +e; U "$R/rel-broken-dbcorrupt" eelco --uitvoeren >"$R/up3.log" 2>&1; RC=$?; set -e
[ "$RC" = 1 ] && pass "database-beschadigende release: update meldt falen" || { cat "$R/up3.log"; failx "exit $RC"; }
wait_http "http://127.0.0.1:$PORT/api/status" && pass "database teruggezet uit back-up; app gezond"
[ "$(fingerprint)" = "$BEFORE" ] && pass "gegevens identiek na database-rollback"
grep -q db_restored "$R/log/update.log" && pass "databaseherstel gelogd"
# --- 5. gelijktijdigheid ---
( exec 9>"$BASEA/.update.lock"; flock 9; sleep 4 ) & LK=$!; sleep 0.5
expect_exit 2 env bash "$S/50-apphost-update.sh" --app familyplanner --release-dir "$R/rel-ok" --approved-by eelco --uitvoeren; wait $LK; pass "tweede gelijktijdige update wordt geweigerd (lock)"
echo "== KLAAR: alle controles geslaagd (tijdelijke map $R) =="
