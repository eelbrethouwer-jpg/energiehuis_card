#!/usr/bin/env bash
# 50 — Minimale updateketen voor Debian (vervangt de Windows-update-agent): goedgekeurde release → verifiëren → back-up → uitrollen → healthcheck → rollback.
# STANDAARD DRY-RUN. Start alleen na expliciet akkoord (--uitvoeren). Gebruikt de bestaande aanwijzer-/releasemapstructuur van 42-apps-deploy.sh.
usage(){ cat <<'U'
Gebruik: sudo ./50-apphost-update.sh [--uitvoeren] --app familyplanner|homehub --release-dir <map> --approved-by <naam>
  <map> bevat release.json + het tarball (zie docs/UPDATEKETEN.md). Goedkeuring = de release is door een bevoegde goedkeurder gepubliceerd
  (in GitHub-modus: gepubliceerde, niet-concept release van APPHOST_APPROVERS; in deze lokale modus: --approved-by moet in APPHOST_APPROVERS staan én in release.json).
Keten: lock → voorcontrole (gezond, schijfruimte) → manifest + SHA-256 + (indien git aanwezig) commit-id in het tarball → back-up (+ kopie database/sleutel)
       → uitpakken naar releases/<commit> → stop → aanwijzer → start → healthcheck → bij falen: aanwijzer terug (+ database terug bij schemaChange of beschadiging) → start → healthcheck.
Vereist in de config: APPHOST_APPROVERS, en (zonder systemd) APPHOST_START_CMD/APPHOST_STOP_CMD. Nooit meer dan 3 eigen releases bewaren; verwijdert nooit current of de vorige release.
U
}
DIR="$(cd "$(dirname "$0")/../../scripts" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; APP=""; RD=""; BY=""
while [ $# -gt 0 ]; do case "$1" in --app) APP="${2:?}"; shift;; --release-dir) RD="${2:?}"; shift;; --approved-by) BY="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner
: "${FP_APP_DIR:=/opt/familie-planner}" "${HH_APP_DIR:=/opt/homehub}" "${FP_DATA_DIR:=/var/lib/familie-planner}" "${HH_DATA_DIR:=/var/lib/homehub}" "${NODE_BIN:=/opt/node/bin/node}" "${APPHOST_BACKUP_DIR:=/var/backups/apphost}" "${APPHOST_NO_SYSTEMCTL:=0}" "${HEALTH_WAIT_S:=45}" "${MIN_FREE_MB:=500}"
need_var APPHOST_APPROVERS
case "$APP" in
  familyplanner) BASE="$FP_APP_DIR"; DATA="$FP_DATA_DIR"; DB="$FP_DATA_DIR/family-hub.db"; SVC=familie-planner; HURL="${FP_HEALTH_URL:-http://127.0.0.1:${FP_PORT:-3000}/api/status}";;
  homehub) BASE="$HH_APP_DIR"; DATA="$HH_DATA_DIR"; DB="$HH_DATA_DIR/homehub.db"; SVC=homehub-core; HURL="${HH_HEALTH_URL:-http://127.0.0.1:${HH_PORT:-8781}/api/v1/health}";;
  *) die "--app moet familyplanner of homehub zijn";;
esac
[ -d "$RD" ] || die "--release-dir is geen map"; [ -n "$BY" ] || die "--approved-by is verplicht"
case " $APPHOST_APPROVERS " in *" $BY "*) ;; *) nogo "'$BY' staat niet in APPHOST_APPROVERS: geen akkoord.";; esac
jget(){ "$NODE_BIN" -e "const j=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));const v=j[process.argv[2]];process.stdout.write(v===undefined?'':String(v))" "$RD/release.json" "$1"; }
[ -r "$RD/release.json" ] || nogo "release.json ontbreekt"
M_APP="$(jget app)"; M_COMMIT="$(jget commit)"; M_SHA="$(jget tarballSha256)"; M_FILE="$(jget tarball)"; M_SCHEMA="$(jget schemaChange)"; M_BY="$(jget approvedBy)"; M_VER="$(jget version)"
[ "$M_APP" = "$APP" ] || nogo "release.json is voor '$M_APP', niet voor '$APP'"
[[ "$M_COMMIT" =~ ^[0-9a-f]{40}$ ]] || nogo "commit in release.json is geen volledige SHA"
[[ "$M_SHA" =~ ^[0-9a-f]{64}$ ]] || nogo "tarballSha256 ongeldig"
[[ "$M_FILE" =~ ^[A-Za-z0-9._-]+$ ]] || nogo "ongeldige bestandsnaam van het tarball"
[ "$M_BY" = "$BY" ] || nogo "release.json is goedgekeurd door '$M_BY', niet door '$BY'"
[ "$M_SCHEMA" = true ] || [ "$M_SCHEMA" = false ] || nogo "schemaChange moet true of false zijn (geen aanname)"
TB="$RD/$M_FILE"; [ -r "$TB" ] || nogo "tarball ontbreekt"
[ "$(sha256sum "$TB" | cut -d' ' -f1)" = "$M_SHA" ] || nogo "SHA-256 van het tarball komt niet overeen met release.json"
tar -tzf "$TB" | grep -qE '(^|/)\.\./|^/' && nogo "tarball bevat onveilige paden"
if command -v git >/dev/null; then TID="$(gunzip -c "$TB" | git get-tar-commit-id 2>/dev/null || true)"; if [ -n "$TID" ] && [ "$TID" != "$M_COMMIT" ]; then nogo "commit in het tarball ($TID) komt niet overeen met release.json ($M_COMMIT)"; fi; [ -n "$TID" ] && ok "commit-identiteit in het tarball klopt ($TID)" || warn "geen commit-id in het tarball (niet met git archive gemaakt): identiteit alleen via SHA-256"; else warn "git ontbreekt: commit-identiteit niet gecontroleerd"; fi
REL="$BASE/releases/$M_COMMIT"; [ -e "$REL" ] && nogo "release $M_COMMIT is al aanwezig (reeds uitgerold of eerder mislukt): niet overschrijven"
[ -L "$BASE/current" ] || nogo "geen huidige release ($BASE/current): eerst 42-apps-deploy.sh"
PREV="$(readlink -f "$BASE/current")"
free_mb="$(df -Pm "$BASE" | awk 'NR==2{print $4}')"; [ "$free_mb" -ge "$MIN_FREE_MB" ] || nogo "te weinig schijfruimte (${free_mb} MB < ${MIN_FREE_MB} MB)"
# De lock-descriptor (9) mag NIET naar de gestarte service lekken: anders houdt de service de lock vast nadat het script klaar is.
svc(){ # $1=start|stop
  if [ "$APPHOST_NO_SYSTEMCTL" = 1 ]; then local v="APPHOST_${1^^}_CMD"; [ -n "${!v:-}" ] || die "$v ontbreekt (zonder systemd)"; bash -c "${!v}" 9>&-; else systemctl "$1" "$SVC.service" 9>&-; fi; }
healthy(){ for _ in $(seq 1 "$HEALTH_WAIT_S"); do curl -fsS -m 3 -o /dev/null "$HURL" 2>/dev/null && return 0; sleep 1; done; return 1; }
jlog(){ printf '{"at":"%s","app":"%s","event":"%s","detail":"%s"}\n' "$(date -u +%FT%TZ)" "$APP" "$1" "${2//\"/\'}" | tee -a "$LOG_DIR/update.log" >&2; }
exec 9>"$BASE/.update.lock"; flock -n 9 || nogo "er loopt al een update voor $APP"
log "Plan: $APP $(basename "$PREV") → ${M_COMMIT:0:12} (v$M_VER), schemaChange=$M_SCHEMA, goedgekeurd door $BY"
if [ "$APPLY" != 1 ]; then ok "Dry-run: alle controles zijn geslaagd; er is niets gewijzigd."; summary; exit 0; fi
if [ "$APPHOST_NO_SYSTEMCTL" != 1 ]; then systemctl is-active --quiet "$SVC.service" || nogo "service draait niet: niet updaten (eerst herstellen)"; fi
healthy || nogo "huidige versie is niet gezond: niet updaten"
# back-up vóór wijzigen (app-eigen consistente back-up + kopie van sleutel); alleen gecontroleerde back-ups tellen
umask 077; mkdir -p "$APPHOST_BACKUP_DIR/pre-update"
PRE="$APPHOST_BACKUP_DIR/pre-update/$APP-$(date -u +%Y%m%d-%H%M%S).db"
case "$APP" in
  familyplanner) ( cd "$PREV" && env FAMILY_HUB_DB="$DB" FAMILY_HUB_BACKUP_DIR="$APPHOST_BACKUP_DIR/pre-update/fp-tmp" "$NODE_BIN" --no-warnings server/index.ts --backup >/dev/null ) || nogo "back-up vooraf mislukt"; cp -p "$(ls -1t "$APPHOST_BACKUP_DIR/pre-update/fp-tmp"/*.db | head -1)" "$PRE"; rm -rf "$APPHOST_BACKUP_DIR/pre-update/fp-tmp"; [ -f "$DB.secret" ] && cp -p "$DB.secret" "$PRE.secret";;
  homehub) ( cd "$PREV" && env HOMEHUB_DB="$DB" "$NODE_BIN" --no-warnings core/src/cli.ts backup --dir "$APPHOST_BACKUP_DIR/pre-update/hh-tmp" </dev/null >/dev/null ) || nogo "back-up vooraf mislukt"; cp -p "$(ls -1t "$APPHOST_BACKUP_DIR/pre-update/hh-tmp"/*.db | head -1)" "$PRE"; rm -rf "$APPHOST_BACKUP_DIR/pre-update/hh-tmp";;
esac
[ -s "$PRE" ] || nogo "back-up vooraf is leeg"; PRE_SHA="$(sha256sum "$PRE" | cut -d' ' -f1)"; jlog backup "$PRE sha256=${PRE_SHA:0:12}"
mkdir -p "$REL"; tar -xzf "$TB" -C "$REL"; chmod -R go-w "$REL"; jlog staged "$REL"
rollback(){
  jlog rollback_start "$1"
  svc stop || true
  ln -sfn "$PREV" "$BASE/current.new"; mv -T "$BASE/current.new" "$BASE/current"
  # De database gaat ALTIJD terug naar de back-up van vlak vóór de update (service staat stil; venster kort): een mislukte start of migratie kan de database hebben gewijzigd,
  # en oude code werkt niet op een nieuwer schema (migraties zijn alleen-vooruit). Schrijfacties binnen dat korte venster gaan verloren; dat is bewust en wordt gelogd.
  rm -f "$DB-wal" "$DB-shm"; cp -p "$PRE" "$DB.rollback.tmp" && mv -f "$DB.rollback.tmp" "$DB"; jlog db_restored "uit $PRE (schemaChange=$M_SCHEMA)"
  svc start; if healthy; then jlog rollback_ok "vorige release $(basename "$PREV") draait weer"; else jlog rollback_failed "HANDMATIG INGRIJPEN NODIG: vorige release niet gezond"; fi
}
svc stop; ln -sfn "$REL" "$BASE/current.new"; mv -T "$BASE/current.new" "$BASE/current"; jlog switched "$M_COMMIT"
svc start
if healthy; then
  # na een geslaagde update: oude eigen releases opruimen (alleen 40-hex-mappen; nooit current of vorige)
  mapfile -t old < <(cd "$BASE/releases" && ls -1t | grep -E '^[0-9a-f]{40}$' | tail -n +4)
  for d in "${old[@]:-}"; do [ -n "$d" ] && [ "$BASE/releases/$d" != "$PREV" ] && [ "$BASE/releases/$d" != "$REL" ] && rm -rf -- "$BASE/releases/$d" && jlog pruned "$d"; done
  printf '{"app":"%s","commit":"%s","version":"%s","previous":"%s","at":"%s","approvedBy":"%s"}\n' "$APP" "$M_COMMIT" "$M_VER" "$(basename "$PREV")" "$(date -u +%FT%TZ)" "$BY" > "$BASE/last-update.json"
  jlog success "$APP v$M_VER ($M_COMMIT)"; ok "Update geslaagd en gezond."; summary; exit 0
fi
jlog health_failed "nieuwe release niet gezond binnen ${HEALTH_WAIT_S}s"
rollback "health"
bad "Update mislukt en teruggedraaid (zie $LOG_DIR/update.log)"; exit 1
