#!/usr/bin/env bash
# 45 — Import van HomeHub Core op VM 103 uit een Windows-export (46-homehub-export.ps1). NOOIT bestaande gegevens overschrijven; start niets.
usage(){ cat <<'U'
Gebruik: sudo ./45-homehub-import.sh --bundle <exportmap> [--uitvoeren]
Voorwaarden (anders NO-GO): doeldatabase bestaat NIET; SHA256SUMS kloppen; de database is intact en heeft een bekende (niet nieuwere) schemaversie (Core migreert oudere versies zelf bij de start).
Neemt NIET over: het Home Assistant-tokenbestand (maak op de nieuwe host een nieuw token, trek het oude in) en de Windows-update-agent (zie docs/01-ARCHITECTUUR.md: geen Linux-uitvoerder).
Het env-bestand van Windows wordt NIET blind overgenomen: paden en hosts verschillen; maak /etc/homehub/core.env uit config/homehub-core.env.example en vergelijk met de export.
U
}
DIR="$(cd "$(dirname "$0")/../../scripts" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; B=""
while [ $# -gt 0 ]; do case "$1" in --bundle) B="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner
: "${HH_APP_DIR:=/opt/homehub}" "${HH_DATA_DIR:=/var/lib/homehub}" "${HH_USER:=homehub}" "${NODE_BIN:=/opt/node/bin/node}"
[ -d "$B" ] || die "--bundle is geen map"; APP="$HH_APP_DIR/current"; [ -d "$APP" ] || die "HomeHub niet uitgerold ($APP)"
TARGET="$HH_DATA_DIR/homehub.db"; [ -e "$TARGET" ] && nogo "Doeldatabase bestaat al ($TARGET): nooit overschrijven."
( cd "$B" && sha256sum -c SHA256SUMS ) >&2 || nogo "SHA256SUMS kloppen niet."
RES="$("$NODE_BIN" --no-warnings --input-type=module -e "
import {verifyBackup} from '$APP/core/src/backup.ts'; import {MIGRATIONS} from '$APP/core/src/db.ts';
const r=verifyBackup('$B/homehub.db',MIGRATIONS.length); console.log(JSON.stringify(r)); process.exit(r.ok?0:1);")" || nogo "Controle mislukt: $RES"
log "Databasecontrole: $RES"
run install -m 0600 "$B/homehub.db" "$TARGET"
if [ "$(id -u)" = 0 ] && id "$HH_USER" >/dev/null 2>&1; then run chown "$HH_USER:$HH_USER" "$TARGET"; fi
ok "Database geplaatst (0600). Nog te doen door de eigenaar: /etc/homehub/core.env, HA-token (nieuw), dan starten en inloggen. Instellingen per apparaat: exporteer/importeer in HomeHub (nieuwe origin = lege localStorage)."
summary
