#!/usr/bin/env bash
# Healthcheck (VM 103): alleen lezen. Exit 0 = alles OK, 1 = minstens één controle mislukt.
set -uo pipefail
bad=0
chk(){ if curl -fsS -m 5 -o /dev/null "$2"; then echo "OK   $1"; else echo "FOUT $1 ($2)"; bad=1; fi; }
[ "${APPHOST_SKIP_CADDY:-0}" = 1 ] || chk "Familie planner (via Caddy)" "http://127.0.0.1:8090/api/status"
chk "Familie planner (direct)"    "http://127.0.0.1:${FP_PORT:-3000}/api/status"
[ "${APPHOST_SKIP_CADDY:-0}" = 1 ] || chk "HomeHub frontend (Caddy)"    "http://127.0.0.1:8080/js/version.js"
chk "HomeHub Core"                "http://127.0.0.1:${HH_PORT:-8781}/api/v1/health"
if [ "${APPHOST_NO_DISK:-0}" != 1 ]; then use="$(df --output=pcent / | tail -1 | tr -dc 0-9)"; [ "${use:-100}" -lt 85 ] && echo "OK   schijf ${use}%" || { echo "FOUT schijf ${use}% vol"; bad=1; }; fi
exit "$bad"
