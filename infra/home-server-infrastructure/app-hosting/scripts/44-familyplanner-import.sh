#!/usr/bin/env bash
# 44 — Import van Familie planner op VM 103. NOOIT bestaande gegevens overschrijven; start de dienst niet.
usage(){ cat <<'U'
Gebruik: sudo ./44-familyplanner-import.sh --bundle <exportmap> [--uitvoeren]
Voorwaarden (anders NO-GO): doeldatabase bestaat NIET, dienst draait NIET, SHA256SUMS kloppen, `--verify-backup` slaagt. Herstelt met de eigen herstelfunctie van de app
(`--restore --yes`: schema-migratie, WAL-opruiming, atomair), plaatst `.secret` (0600) en het env-bestand (alleen als er geen is; HOST/PUBLIC_URL moeten daarna bewust worden aangepast).
U
}
DIR="$(cd "$(dirname "$0")/../../scripts" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; B=""
while [ $# -gt 0 ]; do case "$1" in --bundle) B="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner
: "${FP_APP_DIR:=/opt/familie-planner}" "${FP_DATA_DIR:=/var/lib/familie-planner}" "${FP_ENV_FILE:=/etc/familie-planner.env}" "${FP_USER:=planner}" "${NODE_BIN:=/opt/node/bin/node}" "${APPHOST_NO_SYSTEMCTL:=0}"
[ -d "$B" ] || die "--bundle is geen map"; APP="$FP_APP_DIR/current"; [ -d "$APP" ] || die "App niet uitgerold ($APP): eerst 42-apps-deploy.sh"
TARGET="$FP_DATA_DIR/family-hub.db"
[ -e "$TARGET" ] && nogo "Doeldatabase bestaat al ($TARGET): nooit overschrijven. Wil je vervangen, doe dat bewust met de herstelprocedure uit docs/OPERATIONS.md van de app."
if [ "$APPHOST_NO_SYSTEMCTL" != 1 ] && command -v systemctl >/dev/null && systemctl is-active --quiet familie-planner 2>/dev/null; then nogo "Dienst draait: stop die eerst (en bedenk waarom hij al draaide)."; fi
( cd "$B" && sha256sum -c SHA256SUMS ) >&2 || nogo "SHA256SUMS kloppen niet: export beschadigd of gewijzigd."
# Sleutel: zonder .secret in de export moet APP_SECRET in het env-bestand staan; anders zijn Google/Microsoft/HA-tokens na herstel onbruikbaar.
if [ ! -f "$B/database.secret" ] && ! grep -qE '^APP_SECRET=.{16,}' "$B/familie-planner.env" 2>/dev/null; then nogo "Geen versleutelingssleutel in de export (geen database.secret en geen APP_SECRET): niet importeren."; fi
# Controle op een WEGWERPLOCATIE: de app maakt anders zelf een nieuwe sleutel naast de database aan.
VTMP="$(mktemp -d)"; trap 'rm -rf "$VTMP"' EXIT
run_sh "cd '$APP' && env FAMILY_HUB_DB='$VTMP/verify.db' '$NODE_BIN' --no-warnings server/index.ts --verify-backup '$B/database.db'"
if [ -f "$B/database.secret" ]; then run install -m 0600 "$B/database.secret" "$TARGET.secret"; else warn "Geen database.secret in de export: controleer APP_SECRET in het env-bestand."; fi
run_sh "cd '$APP' && env FAMILY_HUB_DB='$TARGET' ${APPHOST_ENV_EXTRA:-} '$NODE_BIN' --no-warnings server/index.ts --restore '$B/database.db' --yes"
if [ ! -e "$FP_ENV_FILE" ]; then
  run install -m 0600 "$B/familie-planner.env" "$FP_ENV_FILE"
  run sed -i -e "s#^FAMILY_HUB_DB=.*#FAMILY_HUB_DB=$TARGET#" -e 's#^HOST=.*#HOST=127.0.0.1#' "$FP_ENV_FILE"
  warn "Env-bestand overgenomen en HOST op 127.0.0.1 gezet. Pas PUBLIC_URL en COOKIE_SECURE aan na het inrichten van Tailscale-HTTPS."
else warn "Env-bestand bestaat al ($FP_ENV_FILE): NIET overschreven; vergelijk handmatig met de export."; fi
if [ "$(id -u)" = 0 ] && id "$FP_USER" >/dev/null 2>&1; then run_sh "chown -R '$FP_USER:$FP_USER' '$FP_DATA_DIR' && chmod 0750 '$FP_DATA_DIR' && chmod 0600 '$TARGET' '$TARGET.secret' 2>/dev/null || true"; fi
ok "Import klaar; dienst NIET gestart. Volgende: systemctl start familie-planner, inloggen, aantallen vergelijken met verify.txt uit de export."
summary
