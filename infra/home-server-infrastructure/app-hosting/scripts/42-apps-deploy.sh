#!/usr/bin/env bash
# 42 — Applicatiecode uitrollen uit een gecontroleerd tarball (git archive op een exacte commit). STANDAARD DRY-RUN. Start niets en raakt GEEN gegevens aan.
usage(){ cat <<'U'
Gebruik: sudo ./42-apps-deploy.sh [--uitvoeren] --app familyplanner|homehub --source <tarball> --sha256 <hash> --commit <40 hex>
Pakt uit naar <app-map>/releases/<commit>, zet de aanwijzer `current` om (atomair) en laat de vorige release staan (rollback = aanwijzer terug).
Maakt GEEN env-bestand aan dat bestaat, overschrijft nooit gegevens en start de service NIET (eerst importeren, dan starten: een eerste start maakt anders een lege database).
U
}
DIR="$(cd "$(dirname "$0")/../../scripts" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; APP=""; SRC=""; SHA=""; COMMIT=""
while [ $# -gt 0 ]; do case "$1" in --app) APP="${2:?}"; shift;; --source) SRC="${2:?}"; shift;; --sha256) SHA="${2:?}"; shift;; --commit) COMMIT="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner; : "${FP_APP_DIR:=/opt/familie-planner}" "${HH_APP_DIR:=/opt/homehub}" "${FP_USER:=planner}" "${HH_USER:=homehub}"
case "$APP" in familyplanner) BASE="$FP_APP_DIR"; USERN="$FP_USER";; homehub) BASE="$HH_APP_DIR"; USERN="$HH_USER";; *) die "--app moet familyplanner of homehub zijn";; esac
[ -r "$SRC" ] || die "--source onleesbaar"; [[ "$SHA" =~ ^[0-9a-f]{64}$ ]] || die "--sha256 (64 hex) vereist"; [[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || die "--commit (volledige SHA) vereist"
[ "$(sha256sum "$SRC" | cut -d' ' -f1)" = "$SHA" ] || nogo "SHA-256 komt niet overeen: niet uitrollen."
tar -tzf "$SRC" | grep -qE '(^|/)\.\./|^/' && nogo "Tarball bevat onveilige paden."
REL="$BASE/releases/$COMMIT"; [ -e "$REL" ] && nogo "Release $COMMIT bestaat al (nooit overschrijven)."
run mkdir -p "$REL"; run tar -xzf "$SRC" -C "$REL"
run_sh "chown -R root:root '$REL' && chmod -R go-w '$REL'"
if [ -L "$BASE/current" ]; then log "Vorige release: $(readlink "$BASE/current") (blijft staan voor rollback)"; fi
run ln -sfn "$REL" "$BASE/current.new"; run mv -T "$BASE/current.new" "$BASE/current"
ok "Release $COMMIT staat klaar; service NIET gestart. Rollback: ln -sfn <vorige release> $BASE/current && systemctl restart <service>."
summary
