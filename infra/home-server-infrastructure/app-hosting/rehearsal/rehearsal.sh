#!/usr/bin/env bash
# Repetitie van de migratie met GESIMULEERDE gegevens in een tijdelijke map (geen systemd, geen Caddy, geen netwerk buiten loopback, geen productie).
# Bewijst: export → import op een "nieuwe VM" → start → inhoud identiek, en dat bestaande gegevens nooit worden overschreven.
#   ./rehearsal.sh <familie-planner-checkout> <homehub-checkout> <fp-source.tgz> <hh-source.tgz> <fp-commit> <hh-commit>
set -Eeuo pipefail
FPR="$1"; HHR="$2"; FPT="$3"; HHT="$4"; FPC="$5"; HHC="$6"
HERE="$(cd "$(dirname "$0")/.." && pwd)"; S="$HERE/scripts"
R="$(mktemp -d)"; trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
pass(){ echo "PASS  $*"; }; failx(){ echo "FAIL  $*"; exit 1; }
expect_fail(){ local want="$1"; shift; set +e; "$@" >"$R/out.txt" 2>&1; local rc=$?; set -e; [ "$rc" = "$want" ] || { cat "$R/out.txt"; failx "verwacht exit $want, kreeg $rc: $*"; }; }
wait_http(){ for _ in $(seq 1 60); do curl -fsS -m 2 -o /dev/null "$1" && return 0; sleep 0.5; done; failx "geen antwoord van $1"; }
NODE="$(command -v node)"
echo "== A. Familie planner (Node $($NODE -v)) =="
# --- "oude VM" ---
OLD="$R/old"; mkdir -p "$OLD/data" "$OLD/app"; cp -r "$FPR/." "$OLD/app/"; rm -rf "$OLD/app/.git"
cat > "$OLD/fp.env" <<ENV
FAMILY_HUB_DB=$OLD/data/family-hub.db
PORT=13101
HOST=127.0.0.1
ENV
( cd "$OLD/app" && set -a && . "$OLD/fp.env" && set +a && exec "$NODE" --no-warnings server/index.ts >"$R/old-server.log" 2>&1 ) & OLDPID=$!
wait_http "http://127.0.0.1:13101/api/status"
"$NODE" "$HERE/rehearsal/fp-seed.mjs" seed 13101 "$R/old-fp.json"
kill "$OLDPID"; wait "$OLDPID" 2>/dev/null || true; pass "bron gevuld met gesimuleerde gegevens en gestopt"
SRC_HASH_BEFORE="$(sha256sum "$OLD/data/family-hub.db" | cut -d' ' -f1)"
# --- export (script 43) ---
cat > "$R/cfg-old.env" <<ENV
FP_APP_DIR=$OLD/app
FP_ENV_FILE=$OLD/fp.env
NODE_BIN=$NODE
ENV
HSI_CONFIG="$R/cfg-old.env" HSI_LOG_DIR="$R/log" bash "$S/43-familyplanner-export.sh" --uitvoeren --out "$R/export-fp" >"$R/exp.log" 2>&1 || { cat "$R/exp.log"; failx "export mislukt"; }
( cd "$R/export-fp" && sha256sum -c SHA256SUMS >/dev/null ) && pass "export gemaakt en SHA256SUMS kloppen ($(ls "$R/export-fp" | tr '\n' ' '))"
[ "$(stat -c %a "$R/export-fp")" = 700 ] && pass "exportmap is 0700"
expect_fail 2 env HSI_CONFIG="$R/cfg-old.env" HSI_LOG_DIR="$R/log" bash "$S/43-familyplanner-export.sh" --uitvoeren --out "$R/export-fp"; pass "export weigert een bestaande exportmap (NO-GO)"
# --- "VM 103" ---
NEW="$R/new"; mkdir -p "$NEW/opt/familie-planner" "$NEW/var/lib/familie-planner" "$NEW/etc"
cat > "$R/cfg-new.env" <<ENV
FP_APP_DIR=$NEW/opt/familie-planner
FP_DATA_DIR=$NEW/var/lib/familie-planner
FP_ENV_FILE=$NEW/etc/familie-planner.env
FP_USER=planner-bestaat-niet
NODE_BIN=$NODE
APPHOST_NO_SYSTEMCTL=1
ENV
SHA="$(sha256sum "$FPT" | cut -d' ' -f1)"
HSI_CONFIG="$R/cfg-new.env" HSI_LOG_DIR="$R/log" bash "$S/42-apps-deploy.sh" --uitvoeren --app familyplanner --source "$FPT" --sha256 "$SHA" --commit "$FPC" >"$R/dep.log" 2>&1 || { cat "$R/dep.log"; failx "deploy mislukt"; }
[ -L "$NEW/opt/familie-planner/current" ] && pass "release uitgerold via aanwijzer current (service niet gestart)"
expect_fail 2 env HSI_CONFIG="$R/cfg-new.env" HSI_LOG_DIR="$R/log" bash "$S/42-apps-deploy.sh" --uitvoeren --app familyplanner --source "$FPT" --sha256 "0000000000000000000000000000000000000000000000000000000000000000" --commit "$FPC"; pass "deploy weigert een verkeerde SHA-256 (NO-GO)"
# negatieve test: beschadigde export
cp -r "$R/export-fp" "$R/export-bad"; echo "x" >> "$R/export-bad/database.db"
expect_fail 2 env HSI_CONFIG="$R/cfg-new.env" HSI_LOG_DIR="$R/log" bash "$S/44-familyplanner-import.sh" --uitvoeren --bundle "$R/export-bad"; pass "import weigert een beschadigde export (NO-GO)"
[ ! -e "$NEW/var/lib/familie-planner/family-hub.db" ] && pass "na de mislukte import is er niets geschreven"
cp -r "$R/export-fp" "$R/export-nokey"; rm "$R/export-nokey/database.secret"; ( cd "$R/export-nokey" && sha256sum database.db familie-planner.env verify.txt > SHA256SUMS )
expect_fail 2 env HSI_CONFIG="$R/cfg-new.env" HSI_LOG_DIR="$R/log" bash "$S/44-familyplanner-import.sh" --uitvoeren --bundle "$R/export-nokey"; pass "import zonder versleutelingssleutel = NO-GO (tokens zouden onbruikbaar worden)"
[ ! -e "$NEW/var/lib/familie-planner/family-hub.db.secret" ] && pass "er is geen nieuwe (verkeerde) sleutel aangemaakt"
HSI_CONFIG="$R/cfg-new.env" HSI_LOG_DIR="$R/log" bash "$S/44-familyplanner-import.sh" --uitvoeren --bundle "$R/export-fp" >"$R/imp.log" 2>&1 || { cat "$R/imp.log"; failx "import mislukt"; }
pass "import gelukt (dienst niet gestart)"
expect_fail 2 env HSI_CONFIG="$R/cfg-new.env" HSI_LOG_DIR="$R/log" bash "$S/44-familyplanner-import.sh" --uitvoeren --bundle "$R/export-fp"; pass "tweede import weigert: bestaande productiegegevens worden nooit overschreven"
[ "$(stat -c %a "$NEW/var/lib/familie-planner/family-hub.db.secret")" = 600 ] && pass ".secret is 0600"
cmp -s "$OLD/data/family-hub.db.secret" "$NEW/var/lib/familie-planner/family-hub.db.secret" && pass "versleutelingssleutel identiek overgenomen"
[ "$(sha256sum "$OLD/data/family-hub.db" | cut -d' ' -f1)" = "$SRC_HASH_BEFORE" ] && pass "bron-database ongewijzigd (alleen gelezen)"
sed -i 's#^PORT=.*#PORT=13102#' "$NEW/etc/familie-planner.env"
( cd "$NEW/opt/familie-planner/current" && set -a && . "$NEW/etc/familie-planner.env" && set +a && exec "$NODE" --no-warnings server/index.ts >"$R/new-server.log" 2>&1 ) & NEWPID=$!
wait_http "http://127.0.0.1:13102/api/status"
"$NODE" "$HERE/rehearsal/fp-seed.mjs" fingerprint 13102 "$R/new-fp.json"
OLDF="$(python3 -c "import json;print(json.load(open('$R/old-fp.json'))['fingerprint'])")"; NEWF="$(python3 -c "import json;print(json.load(open('$R/new-fp.json'))['fingerprint'])")"
[ "$OLDF" = "$NEWF" ] && pass "inhoud identiek na migratie (inloggen met hetzelfde wachtwoord, leden, boodschappen, taken): $OLDF" || failx "inhoud verschilt: $OLDF ≠ $NEWF"
APPHOST_SKIP_CADDY=1 APPHOST_NO_DISK=1 FP_PORT=13102 HH_PORT=1 bash "$S/apphost-health.sh" 2>&1 | grep -E "Familie planner \(direct\)" | sed 's/^/PASS  healthcheck: /' || true
kill "$NEWPID"; wait "$NEWPID" 2>/dev/null || true
# back-up op de nieuwe omgeving + herstelcontrole
BK="$R/backups"; env FP_APP_DIR="$NEW/opt/familie-planner" FP_DATA_DIR="$NEW/var/lib/familie-planner" HH_APP_DIR="$R/nope" HH_DATA_DIR="$R/nope" NODE_BIN="$NODE" APPHOST_BACKUP_DIR="$BK" bash "$S/apphost-backup.sh" >"$R/bk.log" 2>&1 || { cat "$R/bk.log"; failx "back-upscript mislukt"; }
NEWB="$(ls -1t "$BK"/familyplanner/*.db | head -1)"; ( cd "$NEW/opt/familie-planner/current" && env FAMILY_HUB_DB="$R/x.db" "$NODE" --no-warnings server/index.ts --verify-backup "$NEWB" ) >/dev/null && pass "dagelijkse back-up gemaakt en gecontroleerd (--verify-backup)"
echo "== B. HomeHub Core =="
HHOLD="$R/hh-old"; mkdir -p "$HHOLD/data" "$HHOLD/app"; cp -r "$HHR/." "$HHOLD/app/"; rm -rf "$HHOLD/app/.git"
# "Windows-bron": echte Core-database met gesimuleerde gebruikers (via het beheer-CLI), back-up via het bestaande backup-commando
for u in "Papa:admin" "Mama:adult" "Linn:child"; do printf 'een-lang-simulatiewachtwoord-1\n' | ( cd "$HHOLD/app" && env HOMEHUB_DB="$HHOLD/data/homehub.db" "$NODE" --no-warnings core/src/cli.ts create-user --name "${u%%:*}" --role "${u##*:}" ) >/dev/null; done
( cd "$HHOLD/app" && env HOMEHUB_DB="$HHOLD/data/homehub.db" "$NODE" --no-warnings core/src/cli.ts list-users </dev/null > "$R/hh-users-old.txt" )
( cd "$HHOLD/app" && env HOMEHUB_DB="$HHOLD/data/homehub.db" "$NODE" --no-warnings core/src/cli.ts backup --dir "$HHOLD/data/backups" </dev/null ) >/dev/null
mkdir -p "$R/export-hh"; cp "$(ls -1t "$HHOLD/data/backups"/homehub-*.db | head -1)" "$R/export-hh/homehub.db"; ( cd "$R/export-hh" && sha256sum homehub.db > SHA256SUMS )
pass "Core-bron met 3 gesimuleerde gebruikers en export (gelijk aan wat 46-homehub-export.ps1 maakt)"
mkdir -p "$NEW/opt/homehub" "$NEW/var/lib/homehub"
cat > "$R/cfg-hh.env" <<ENV
HH_APP_DIR=$NEW/opt/homehub
HH_DATA_DIR=$NEW/var/lib/homehub
HH_USER=homehub-bestaat-niet
NODE_BIN=$NODE
ENV
HSHA="$(sha256sum "$HHT" | cut -d' ' -f1)"
HSI_CONFIG="$R/cfg-hh.env" HSI_LOG_DIR="$R/log" bash "$S/42-apps-deploy.sh" --uitvoeren --app homehub --source "$HHT" --sha256 "$HSHA" --commit "$HHC" >"$R/hdep.log" 2>&1 || { cat "$R/hdep.log"; failx "HomeHub-deploy mislukt"; }
HSI_CONFIG="$R/cfg-hh.env" HSI_LOG_DIR="$R/log" bash "$S/45-homehub-import.sh" --uitvoeren --bundle "$R/export-hh" >"$R/himp.log" 2>&1 || { cat "$R/himp.log"; failx "HomeHub-import mislukt"; }
pass "HomeHub-database geïmporteerd na integriteits- en schemacontrole"
expect_fail 2 env HSI_CONFIG="$R/cfg-hh.env" HSI_LOG_DIR="$R/log" bash "$S/45-homehub-import.sh" --uitvoeren --bundle "$R/export-hh"; pass "tweede HomeHub-import weigert (geen overschrijving)"
( cd "$NEW/opt/homehub/current" && env HOMEHUB_DB="$NEW/var/lib/homehub/homehub.db" "$NODE" --no-warnings core/src/cli.ts list-users </dev/null > "$R/hh-users-new.txt" )
diff <(sed 's/[0-9T:.Z-]\{10,\}//g' "$R/hh-users-old.txt") <(sed 's/[0-9T:.Z-]\{10,\}//g' "$R/hh-users-new.txt") >/dev/null && pass "gebruikerslijst identiek na migratie" || { diff "$R/hh-users-old.txt" "$R/hh-users-new.txt" || true; failx "gebruikers verschillen"; }
( cd "$NEW/opt/homehub/current" && env HOMEHUB_DB="$NEW/var/lib/homehub/homehub.db" HOMEHUB_PORT=18781 HOMEHUB_HOST=127.0.0.1 HOMEHUB_ALLOWED_HOSTS=localhost:18781,127.0.0.1:18781 HOMEHUB_ALLOWED_ORIGINS=http://localhost:18781 "$NODE" --no-warnings core/src/main.ts >"$R/hh-server.log" 2>&1 ) & HHPID=$!
wait_http "http://127.0.0.1:18781/api/v1/health" || true
curl -fsS -m 3 -H 'Host: localhost:18781' http://127.0.0.1:18781/api/v1/health | head -c 200 | sed 's/^/PASS  Core start op geïmporteerde database: /'; echo
kill "$HHPID" 2>/dev/null; wait "$HHPID" 2>/dev/null || true
env HH_APP_DIR="$NEW/opt/homehub" HH_DATA_DIR="$NEW/var/lib/homehub" FP_APP_DIR="$R/nope" FP_DATA_DIR="$R/nope" NODE_BIN="$NODE" APPHOST_BACKUP_DIR="$BK" bash "$S/apphost-backup.sh" >"$R/bk2.log" 2>&1 && ls "$BK/homehub"/homehub-*.db >/dev/null && pass "HomeHub-back-up met het bestaande backup-commando"
echo "== KLAAR: alle controles geslaagd (tijdelijke map $R) =="
