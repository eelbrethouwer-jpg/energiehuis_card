#!/usr/bin/env bash
# 43 — Export van Familie planner op de HUIDIGE (oude) VM. Schrijft ALLEEN naar de exportmap en naar de eigen back-upmap van de app (VACUUM INTO);
# stopt de dienst niet, wijzigt geen bestaande gegevens. De exportmap bevat vertrouwelijke gegevens (hashes, versleutelde tokens, sleutel): 0700.
usage(){ cat <<'U'
Gebruik: ./43-familyplanner-export.sh --out <nieuwe-map> [--uitvoeren]
Maakt met de eigen back-upfunctie van de app (`server/index.ts --backup`) een consistente kopie, controleert die (`--verify-backup`), kopieert die samen met
`<database>.secret` (versleutelingssleutel voor Google/Microsoft/HA-tokens; zonder deze zijn tokens na herstel onbruikbaar) en het env-bestand, en schrijft SHA256SUMS + manifest.
U
}
DIR="$(cd "$(dirname "$0")/../../scripts" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; OUT=""
while [ $# -gt 0 ]; do case "$1" in --out) OUT="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner; : "${FP_APP_DIR:=/opt/familie-planner}" "${FP_ENV_FILE:=/etc/familie-planner.env}" "${NODE_BIN:=node}"
[ -n "$OUT" ] || die "--out is verplicht"; [ -e "$OUT" ] && nogo "Exportmap bestaat al: $OUT (nooit overschrijven)."
need_cmd "$NODE_BIN" "Node ≥ 22.18"; [ -f "$FP_ENV_FILE" ] || die "Env-bestand ontbreekt: $FP_ENV_FILE"
kv(){ grep -E "^$1=" "$FP_ENV_FILE" | tail -1 | cut -d= -f2- || true; }
DB="$(kv FAMILY_HUB_DB)"; [ -f "$DB" ] || die "Database niet gevonden ($DB, uit $FP_ENV_FILE)"
BK="$(kv FAMILY_HUB_BACKUP_DIR)"; BK="${BK:-$(dirname "$DB")/backups}"
log "Bron (alleen lezen, behalve de eigen back-upmap): $DB"
run_sh "cd '$FP_APP_DIR' && set -a && . '$FP_ENV_FILE' && set +a && '$NODE_BIN' --no-warnings server/index.ts --backup"
if [ "$APPLY" = 1 ]; then
  NEW="$(ls -1t "$BK"/*.db 2>/dev/null | head -1)"; [ -f "$NEW" ] || die "Geen back-upbestand gevonden in $BK"
  umask 077; mkdir -p "$OUT"; cp -p "$NEW" "$OUT/database.db"
  [ -f "$DB.secret" ] && cp -p "$DB.secret" "$OUT/database.secret" || warn "Geen $DB.secret: de sleutel staat dan in APP_SECRET (in het env-bestand); controleer dat."
  cp -p "$FP_ENV_FILE" "$OUT/familie-planner.env"
  ( cd "$FP_APP_DIR" && set -a && . "$FP_ENV_FILE" && set +a && "$NODE_BIN" --no-warnings server/index.ts --verify-backup "$OUT/database.db" ) | tee "$OUT/verify.txt"
  ( cd "$OUT" && sha256sum database.db familie-planner.env $( [ -f database.secret ] && echo database.secret ) verify.txt > SHA256SUMS && sha256sum -c SHA256SUMS )
  printf '{"app":"familyplanner","exportedAt":"%s","source":"%s"}\n' "$(date -u +%FT%TZ)" "$(hostname)" > "$OUT/manifest.json"
  chmod -R go-rwx "$OUT"; ok "Export klaar in $OUT (vertrouwelijk: kopieer versleuteld, bijv. met age, en bewaar buiten de server)."
fi
summary
