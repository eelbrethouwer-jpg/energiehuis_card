#!/usr/bin/env bash
# "Service" voor de repetitie (geen systemd), uitgevoerd als de ECHTE serviceaccount: svc.sh start|stop <app-map> <env-bestand> <pid> <log> <entry> <gebruiker>
# Faalinjectie: bestaat <pid>.failstart, dan faalt start (zoals een directe systemd-startfout); bevat <app-map>/current/.fail-start iets, dan faalt start ook.
set -u
case "$1" in
  start)
    [ -e "$4.failstart" ] && [ "$(cat "$4.failstart")" = "$(readlink -f "$2/current")" ] && { echo "faalinjectie: start van $(readlink -f "$2/current") mislukt" >&2; exit 1; }
    [ -e "$2/current/.fail-start" ] && { echo "faalinjectie: .fail-start in release" >&2; exit 1; }
    ( umask 077; cd "$2/current" && set -a && . "$3" && set +a && exec setpriv --reuid="$7" --regid="$7" --init-groups "${NODE_BIN:-node}" --no-warnings "$6" >>"$5" 2>&1 ) 9>&- &
    echo $! > "$4"; disown;;
  stop) [ -f "$4" ] && kill "$(cat "$4")" 2>/dev/null; for _ in $(seq 1 40); do [ -f "$4" ] && kill -0 "$(cat "$4")" 2>/dev/null || break; sleep 0.2; done; rm -f "$4";;
esac
