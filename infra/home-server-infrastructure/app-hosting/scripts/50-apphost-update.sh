#!/usr/bin/env bash
# 50 — Updateketen voor Debian (vervangt de Windows-update-agent): goedgekeurde release → verifiëren → stoppen → koude back-up → uitrollen → healthcheck → rollback.
# STANDAARD DRY-RUN. Elke fout, onderbreking (INT/TERM/HUP) of crash NA het stoppen van de service leidt tot gecontroleerd herstel; een mislukt herstel wordt herkenbaar vastgelegd.
usage(){ cat <<'U'
Gebruik: sudo ./50-apphost-update.sh [--uitvoeren] --app familyplanner|homehub --release-dir <map> --approved-by <naam|id>
         sudo ./50-apphost-update.sh --uitvoeren --app <app> --recover      (herstel na een onderbroken/gecrasht updateproces op basis van het statusbestand)
  <map> bevat release.json + tarball. De goedkeuring is hier alleen een lokale controle; de ECHTE goedkeuring (GitHub, aan de exacte inhoud gebonden) staat in 51-github-release.cjs.
Volgorde: lock → voorcontrole → verificatie → [STOP service] → koude back-up als de servicegebruiker (database stil, geen verlies tussen back-up en stop) → uitpakken → aanwijzer → start → healthcheck.
Faalt iets nadat de service is gestopt (ook een directe systemd-startfout, SIGTERM/SIGINT/SIGHUP of een crash van dit script): rollback = stop → aanwijzer terug → database terug uit de koude back-up (eigenaar/rechten van de
echte serviceaccount, SHA-256 gecontroleerd) → start → healthcheck. Lukt dat niet: exit 3, statusbestand blijft op ROLLBACK_FAILED en nieuwe updates worden geweigerd tot handmatig herstel.
Statusbestand: <app-map>/update.state (stage=stopping|stopped|backed_up|switched|started|done|ROLLBACK_FAILED).
U
}
DIR="$(cd "$(dirname "$0")/../../scripts" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; APP=""; RD=""; BY=""; RECOVER=0
while [ $# -gt 0 ]; do case "$1" in --app) APP="${2:?}"; shift;; --release-dir) RD="${2:?}"; shift;; --approved-by) BY="${2:?}"; shift;; --recover) RECOVER=1;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner
: "${FP_APP_DIR:=/opt/familie-planner}" "${HH_APP_DIR:=/opt/homehub}" "${FP_DATA_DIR:=/var/lib/familie-planner}" "${HH_DATA_DIR:=/var/lib/homehub}" "${FP_USER:=planner}" "${HH_USER:=homehub}" "${NODE_BIN:=/opt/node/bin/node}" "${APPHOST_BACKUP_DIR:=/var/backups/apphost}" "${APPHOST_NO_SYSTEMCTL:=0}" "${HEALTH_WAIT_S:=45}" "${MIN_FREE_MB:=500}"
case "$APP" in
  familyplanner) BASE="$FP_APP_DIR"; DATA="$FP_DATA_DIR"; DB="$FP_DATA_DIR/family-hub.db"; SVC=familie-planner; SUSER="$FP_USER"; SECRET="$DB.secret"; HURL="${FP_HEALTH_URL:-http://127.0.0.1:${FP_PORT:-3000}/api/status}";;
  homehub) BASE="$HH_APP_DIR"; DATA="$HH_DATA_DIR"; DB="$HH_DATA_DIR/homehub.db"; SVC=homehub-core; SUSER="$HH_USER"; SECRET=""; HURL="${HH_HEALTH_URL:-http://127.0.0.1:${HH_PORT:-8781}/api/v1/health}";;
  *) die "--app moet familyplanner of homehub zijn";;
esac
STATE="$BASE/update.state"
jlog(){ printf '{"at":"%s","app":"%s","event":"%s","detail":"%s"}\n' "$(date -u +%FT%TZ)" "$APP" "$1" "${2//\"/\'}" | tee -a "$LOG_DIR/update.log" >&2; }
state_write(){ printf 'stage=%s\napp=%s\nprev=%s\nrel=%s\npre=%s\npre_sha=%s\nsecret_sha=%s\nat=%s\n' "$1" "$APP" "${PREV:-}" "${REL:-}" "${PRE:-}" "${PRE_SHA:-}" "${SECRET_SHA:-}" "$(date -u +%FT%TZ)" > "$STATE.tmp" && mv -f "$STATE.tmp" "$STATE"; }
state_get(){ grep -E "^$1=" "$STATE" 2>/dev/null | head -1 | cut -d= -f2-; }
# uitvoeren als de ECHTE servicegebruiker (database/-wal/-shm en bestanden krijgen dan nooit root als eigenaar)
ASU=(); if [ -n "${APPHOST_RUNAS:-}" ]; then IFS=' ' read -ra ASU <<<"$APPHOST_RUNAS"; elif [ "$(id -u)" = 0 ] && id "$SUSER" >/dev/null 2>&1; then ASU=(runuser -u "$SUSER" --); fi
SGROUP="$(id -gn "$SUSER" 2>/dev/null || echo "$SUSER")"
# De lock-descriptor (9) mag NIET naar de gestarte service lekken.
svc(){ if [ "$APPHOST_NO_SYSTEMCTL" = 1 ]; then local v="APPHOST_${1^^}_CMD"; [ -n "${!v:-}" ] || die "$v ontbreekt (zonder systemd)"; bash -c "${!v}" 9>&-; else systemctl "$1" "$SVC.service" 9>&-; fi; }
healthy(){ for _ in $(seq 1 "$HEALTH_WAIT_S"); do curl -fsS -m 3 -o /dev/null "$HURL" 2>/dev/null 9>&- && return 0; sleep 1 9>&-; done; return 1; }
own_ok(){ # $1=pad $2=modus: controleert eigenaar/groep/modus van de echte serviceaccount
  [ "$(stat -c '%U:%G' "$1" 2>/dev/null)" = "$SUSER:$SGROUP" ] && [ "$(stat -c '%a' "$1" 2>/dev/null)" = "$2" ]; }
fix_own(){ [ "$(id -u)" = 0 ] || return 0; chown "$SUSER:$SGROUP" "$1"; chmod "$2" "$1"; }
restore_db(){ # database terug uit de koude back-up, met eigenaar/rechten van de serviceaccount en SHA-256-controle; geeft 0 bij succes
  rm -f "$DB-wal" "$DB-shm" || return 1
  install -m 0600 "$PRE" "$DB.rollback.tmp" || return 1
  if [ "$(id -u)" = 0 ]; then chown "$SUSER:$SGROUP" "$DB.rollback.tmp" || return 1; fi
  mv -f "$DB.rollback.tmp" "$DB" || return 1
  [ "$(sha256sum "$DB" | cut -d' ' -f1)" = "$PRE_SHA" ] || return 1
  if [ "$(id -u)" = 0 ]; then own_ok "$DB" 600 || return 1; fi
  return 0; }
rollback(){ # niet-onderbreekbaar; elke stap apart gecontroleerd; resultaat 0 = hersteld en gezond
  trap '' INT TERM HUP; local bad=0
  jlog rollback_start "$1 (stage=$(state_get stage))"
  svc stop || jlog rollback_warn "stop gaf een fout (wordt genegeerd: mogelijk al gestopt)"
  if [ -n "${PREV:-}" ]; then ln -sfn "$PREV" "$BASE/current.new" && mv -T -f "$BASE/current.new" "$BASE/current" || bad=1; [ "$(readlink -f "$BASE/current")" = "$PREV" ] || bad=1; fi
  if [ -n "${PRE:-}" ] && [ -s "${PRE:-}" ]; then if restore_db; then jlog db_restored "uit $PRE (sha256 en eigenaar gecontroleerd)"; else jlog rollback_error "database niet (juist) teruggezet"; bad=1; fi; fi
  if [ -n "${SECRET:-}" ] && [ -n "${SECRET_SHA:-}" ] && [ -f "$SECRET" ]; then [ "$(sha256sum "$SECRET" | cut -d' ' -f1)" = "$SECRET_SHA" ] || { jlog rollback_error "versleutelingssleutel is gewijzigd t.o.v. vóór de update"; bad=1; }; fi
  if [ "$bad" = 0 ]; then svc start || { jlog rollback_error "start van de vorige release mislukt"; bad=1; }; fi
  if [ "$bad" = 0 ] && healthy; then jlog rollback_ok "vorige release $(basename "${PREV:-?}") draait weer"; state_write done_rolled_back; return 0; fi
  jlog rollback_failed "HANDMATIG INGRIJPEN NODIG: zie $STATE en $LOG_DIR/update.log"; state_write ROLLBACK_FAILED; return 1; }
NEED_RB=0; FINISHED=0
on_exit(){ local rc=$?; trap - EXIT
  if [ "$NEED_RB" = 1 ] && [ "$FINISHED" = 0 ]; then rollback "exit $rc" && exit 1 || exit 3; fi
  exit "$rc"; }
jget(){ "$NODE_BIN" -e "const j=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));const v=j[process.argv[2]];process.stdout.write(v===undefined?'':String(v))" "$RD/release.json" "$1"; }
[ -d "$BASE" ] || die "app-map ontbreekt: $BASE"
exec 9>"$BASE/.update.lock"; flock -w 3 9 || nogo "er loopt al een update voor $APP"
# ---- herstelmodus / onvolledige vorige update ----
if [ -f "$STATE" ]; then
  ST="$(state_get stage)"
  case "$ST" in
    done|done_rolled_back) ;;
    *) if [ "$RECOVER" = 1 ]; then
         [ "$ST" = ROLLBACK_FAILED ] && warn "vorige rollback was mislukt; nieuwe poging"
         PREV="$(state_get prev)"; REL="$(state_get rel)"; PRE="$(state_get pre)"; PRE_SHA="$(state_get pre_sha)"; SECRET_SHA="$(state_get secret_sha)"; M_SCHEMA=unknown
         [ "$APPLY" = 1 ] || { ok "Dry-run: er is een onvolledige update (stage=$ST); --recover --uitvoeren zou herstellen."; summary; exit 0; }
         [ -n "$PREV" ] || nogo "statusbestand mist de vorige release: handmatig herstel"
         rollback "handmatig --recover (stage=$ST)" && { ok "Herstel geslaagd."; summary; exit 0; } || { bad "Herstel mislukt: handmatig ingrijpen nodig."; exit 3; }
       else nogo "onvolledige vorige update (stage=$ST, zie $STATE): eerst met --recover herstellen of handmatig controleren."; fi;;
  esac
fi
[ "$RECOVER" = 1 ] && { ok "Niets te herstellen (geen onvolledige update)."; summary; exit 0; }
need_var APPHOST_APPROVERS
[ -d "$RD" ] || die "--release-dir is geen map"; [ -n "$BY" ] || die "--approved-by is verplicht"
case " $APPHOST_APPROVERS " in *" $BY "*) ;; *) nogo "'$BY' staat niet in APPHOST_APPROVERS: geen akkoord.";; esac
[ -r "$RD/release.json" ] || nogo "release.json ontbreekt"
M_APP="$(jget app)"; M_COMMIT="$(jget commit)"; M_SHA="$(jget tarballSha256)"; M_FILE="$(jget tarball)"; M_SCHEMA="$(jget schemaChange)"; M_BY="$(jget approvedBy)"; M_VER="$(jget version)"
[ "$M_APP" = "$APP" ] || nogo "release.json is voor '$M_APP', niet voor '$APP'"
[[ "$M_COMMIT" =~ ^[0-9a-f]{40}$ ]] || nogo "commit in release.json is geen volledige SHA"
[[ "$M_SHA" =~ ^[0-9a-f]{64}$ ]] || nogo "tarballSha256 ongeldig"
[[ "$M_FILE" =~ ^[A-Za-z0-9._-]+$ ]] || nogo "ongeldige bestandsnaam van het tarball"
[ "$M_BY" = "$BY" ] || nogo "release.json is goedgekeurd door '$M_BY', niet door '$BY'"
# Verifieerbare GitHub-goedkeuring (zie 51-github-release.cjs): zodra APPHOST_APPROVER_IDS is gezet, is een naam in een JSON-bestand NIET genoeg.
if [ -n "${APPHOST_APPROVER_IDS:-}" ]; then
  [ "$(jget source)" = github-release ] || nogo "release.json komt niet uit 51-github-release.cjs (source != github-release)"
  case " $APPHOST_APPROVER_IDS " in *" $(jget approvedById) "*) ;; *) nogo "approvedById '$(jget approvedById)' staat niet in APPHOST_APPROVER_IDS";; esac
  [[ "$(jget evidenceSha256)" =~ ^[0-9a-f]{64}$ ]] || nogo "bewijs-hash (evidenceSha256) ontbreekt"
  if [ "$(id -u)" = 0 ]; then [ "$(stat -c '%u' "$RD")" = 0 ] && [ -z "$(find "$RD" -maxdepth 1 -perm /022)" ] || nogo "release-map is niet van root of is schrijfbaar voor anderen: vertrouwen niet mogelijk"; fi
fi
[ "$M_SCHEMA" = true ] || [ "$M_SCHEMA" = false ] || nogo "schemaChange moet true of false zijn (geen aanname)"
TB="$RD/$M_FILE"; [ -r "$TB" ] || nogo "tarball ontbreekt"
[ "$(sha256sum "$TB" | cut -d' ' -f1)" = "$M_SHA" ] || nogo "SHA-256 van het tarball komt niet overeen met release.json"
tar -tzf "$TB" | grep -qE '(^|/)\.\./|^/' && nogo "tarball bevat onveilige paden"
if command -v git >/dev/null; then TID="$(gunzip -c "$TB" 2>/dev/null | git get-tar-commit-id 2>/dev/null || true)"; if [ -n "$TID" ] && [ "$TID" != "$M_COMMIT" ]; then nogo "commit in het tarball ($TID) komt niet overeen met release.json ($M_COMMIT)"; fi; [ -n "$TID" ] && ok "commit-identiteit in het tarball klopt ($TID)" || warn "geen commit-id in het tarball: identiteit alleen via SHA-256"; else warn "git ontbreekt: commit-identiteit niet gecontroleerd"; fi
REL="$BASE/releases/$M_COMMIT"; [ -e "$REL" ] && nogo "release $M_COMMIT is al aanwezig (reeds uitgerold of eerder mislukt): niet overschrijven"
[ -L "$BASE/current" ] || nogo "geen huidige release ($BASE/current): eerst 42-apps-deploy.sh"
PREV="$(readlink -f "$BASE/current")"
free_mb="$(df -Pm "$BASE" | awk 'NR==2{print $4}')"; [ "$free_mb" -ge "$MIN_FREE_MB" ] || nogo "te weinig schijfruimte (${free_mb} MB < ${MIN_FREE_MB} MB)"
log "Plan: $APP $(basename "$PREV") → ${M_COMMIT:0:12} (v$M_VER), schemaChange=$M_SCHEMA, goedgekeurd door $BY, uitvoeren als $SUSER"
if [ "$APPLY" != 1 ]; then ok "Dry-run: alle controles zijn geslaagd; er is niets gewijzigd."; summary; exit 0; fi
[ "$APPHOST_NO_SYSTEMCTL" = 1 ] || systemctl is-active --quiet "$SVC.service" || nogo "service draait niet: niet updaten (eerst herstellen)"
healthy || nogo "huidige versie is niet gezond: niet updaten"
[ -f "$DB" ] || nogo "database niet gevonden ($DB)"
if [ "$(id -u)" = 0 ]; then own_ok "$DB" 600 || warn "database heeft niet de verwachte eigenaar/rechten ($SUSER:$SGROUP 600): wordt bij herstel wel zo teruggezet"; fi
# ---- vanaf hier: elke fout → rollback ----
umask 077; mkdir -p "$APPHOST_BACKUP_DIR/pre-update"
PRE="$APPHOST_BACKUP_DIR/pre-update/$APP-$(date -u +%Y%m%d-%H%M%S).db"; PRE_SHA=""; SECRET_SHA=""
NEED_RB=1; trap on_exit EXIT; trap 'exit 130' INT; trap 'exit 143' TERM; trap 'exit 129' HUP
state_write stopping; jlog stopping "service wordt gestopt (database wordt stil)"
svc stop; state_write stopped
# Koude back-up: service staat stil, dus er kan niets meer worden geschreven tussen back-up en stop (geen verlies bij rollback).
TMPD="$DATA/.update-tmp"; rm -rf "$TMPD"
"${ASU[@]}" mkdir -m 0700 "$TMPD"
case "$APP" in
  familyplanner) ( cd "$PREV" && "${ASU[@]}" env FAMILY_HUB_DB="$DB" FAMILY_HUB_BACKUP_DIR="$TMPD" "$NODE_BIN" --no-warnings server/index.ts --backup >/dev/null );;
  homehub) ( cd "$PREV" && "${ASU[@]}" env HOMEHUB_DB="$DB" "$NODE_BIN" --no-warnings core/src/cli.ts backup --dir "$TMPD" </dev/null >/dev/null );;
esac
NEWB="$(ls -1t "$TMPD"/*.db 2>/dev/null | head -1)"; [ -n "$NEWB" ] && [ -s "$NEWB" ] || { jlog backup_failed "geen back-upbestand"; exit 1; }
install -m 0600 "$NEWB" "$PRE"; rm -rf "$TMPD"; PRE_SHA="$(sha256sum "$PRE" | cut -d' ' -f1)"
if [ -n "$SECRET" ] && [ -f "$SECRET" ]; then install -m 0600 "$SECRET" "$PRE.secret"; SECRET_SHA="$(sha256sum "$SECRET" | cut -d' ' -f1)"; fi
jlog backup "$PRE sha256=${PRE_SHA:0:12}"; state_write backed_up
mkdir -p "$REL"; tar -xzf "$TB" -C "$REL"; chmod -R go-w,a+rX "$REL"; chmod 755 "$REL"; jlog staged "$REL"
ln -sfn "$REL" "$BASE/current.new"; mv -T -f "$BASE/current.new" "$BASE/current"; state_write switched; jlog switched "$M_COMMIT"
svc start; state_write started
if healthy; then
  FINISHED=1; NEED_RB=0; trap - EXIT INT TERM HUP
  mapfile -t old < <(cd "$BASE/releases" && ls -1t | grep -E '^[0-9a-f]{40}$' | tail -n +4)
  for d in "${old[@]:-}"; do [ -n "$d" ] && [ "$BASE/releases/$d" != "$PREV" ] && [ "$BASE/releases/$d" != "$REL" ] && rm -rf -- "$BASE/releases/$d" && jlog pruned "$d"; done
  printf '{"app":"%s","commit":"%s","version":"%s","previous":"%s","at":"%s","approvedBy":"%s"}\n' "$APP" "$M_COMMIT" "$M_VER" "$(basename "$PREV")" "$(date -u +%FT%TZ)" "$BY" > "$BASE/last-update.json"
  state_write done; jlog success "$APP v$M_VER ($M_COMMIT)"; ok "Update geslaagd en gezond."; summary; exit 0
fi
jlog health_failed "nieuwe release niet gezond binnen ${HEALTH_WAIT_S}s"
exit 1
