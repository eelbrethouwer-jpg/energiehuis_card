#!/usr/bin/env bash
# Eenvoudige "service" voor de repetitie (geen systemd): svc.sh start|stop <app-map> <env-bestand> <pidbestand> <logbestand>
set -u
case "$1" in
  start) ( cd "$2/current" && set -a && . "$3" && set +a && exec "${NODE_BIN:-node}" --no-warnings server/index.ts >>"$5" 2>&1 ) & echo $! > "$4"; disown;;
  stop) [ -f "$4" ] && kill "$(cat "$4")" 2>/dev/null; for _ in $(seq 1 30); do [ -f "$4" ] && kill -0 "$(cat "$4")" 2>/dev/null || break; sleep 0.2; done; rm -f "$4";;
esac
