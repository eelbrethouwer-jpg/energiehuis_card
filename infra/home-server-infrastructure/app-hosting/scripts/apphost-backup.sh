#!/usr/bin/env bash
# Dagelijkse, consistente back-up van Familie planner en HomeHub Core (VM 103). Verwijdert nooit iets buiten de eigen, streng gefilterde back-upbestanden.
# Een back-up op dezelfde schijf is geen back-up: de eigenaar kopieert APPHOST_BACKUP_DIR (versleuteld) naar een andere plek; deze script doet dat NIET zelf.
set -Eeuo pipefail; umask 077
: "${FP_APP_DIR:=/opt/familie-planner}" "${HH_APP_DIR:=/opt/homehub}" "${FP_DATA_DIR:=/var/lib/familie-planner}" "${HH_DATA_DIR:=/var/lib/homehub}" "${FP_ENV_FILE:=/etc/familie-planner.env}" "${HH_ENV_FILE:=/etc/homehub/core.env}" "${NODE_BIN:=/opt/node/bin/node}" "${APPHOST_BACKUP_DIR:=/var/backups/apphost}" "${KEEP:=14}"
fail=0
mkdir -p "$APPHOST_BACKUP_DIR/familyplanner" "$APPHOST_BACKUP_DIR/homehub"
stamp="$(date -u +%Y%m%d-%H%M%S)"
if [ -d "$FP_APP_DIR/current" ] && [ -f "$FP_DATA_DIR/family-hub.db" ]; then
  ( cd "$FP_APP_DIR/current" && env FAMILY_HUB_DB="$FP_DATA_DIR/family-hub.db" FAMILY_HUB_BACKUP_DIR="$APPHOST_BACKUP_DIR/familyplanner" "$NODE_BIN" --no-warnings server/index.ts --backup ) || { echo "FOUT: back-up Familie planner mislukt" >&2; fail=1; }
  [ -f "$FP_DATA_DIR/family-hub.db.secret" ] && install -m 0600 "$FP_DATA_DIR/family-hub.db.secret" "$APPHOST_BACKUP_DIR/familyplanner/family-hub.db.secret"
fi
if [ -d "$HH_APP_DIR/current" ] && [ -f "$HH_DATA_DIR/homehub.db" ]; then
  ( cd "$HH_APP_DIR/current" && env HOMEHUB_DB="$HH_DATA_DIR/homehub.db" "$NODE_BIN" --no-warnings core/src/cli.ts backup --dir "$APPHOST_BACKUP_DIR/homehub" --keep "$KEEP" </dev/null ) || { echo "FOUT: back-up HomeHub mislukt" >&2; fail=1; }
fi
# Familie planner bewaart zelf 14 stuks; hier alleen controleren dat er een recente en leesbare back-up is.
for d in familyplanner homehub; do
  newest="$(ls -1t "$APPHOST_BACKUP_DIR/$d"/*.db 2>/dev/null | head -1 || true)"
  if [ -n "$newest" ]; then ( cd "$(dirname "$newest")" && sha256sum "$(basename "$newest")" > "$(basename "$newest").sha256" ); echo "OK $d: $(basename "$newest")"; fi
done
exit "$fail"
