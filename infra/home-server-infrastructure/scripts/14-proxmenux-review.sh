#!/usr/bin/env bash
# 14 — ProxMenux: installatiescript ophalen en BEOORDELEN, nooit uitvoeren. Alleen-lezen voor de Proxmox-host: schrijft uitsluitend in een tijdelijke map.
usage(){ cat <<'U'
Gebruik: ./14-proxmenux-review.sh [--ref <commit-sha>]
Haalt install_proxmenux.sh van GitHub op (op een vaste commit als --ref is gegeven), toont sha256, aantal regels en risicovolle opdrachten,
en voert het script NIET uit. Draai dit op een aparte machine (bijv. de dev-VM) en neem de uitvoer mee naar de beoordeling.
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; REF="main"
while [ $# -gt 0 ]; do case "$1" in --ref) REF="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
need_cmd curl "curl"; need_cmd sha256sum "coreutils"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
URL="https://raw.githubusercontent.com/MacRimi/ProxMenux/${REF}/install_proxmenux.sh"
log "Ophalen (niet uitvoeren): $URL"
curl -fsSL --max-time 60 -o "$TMP/install.sh" "$URL" || die "Ophalen mislukt"
log "sha256: $(sha256sum "$TMP/install.sh" | cut -d' ' -f1)   regels: $(wc -l <"$TMP/install.sh")"
[ "$REF" = "main" ] && warn "Referentie 'main' is geen vaste versie: gebruik een commit-SHA of tag voor een reproduceerbare beoordeling."
log "Risicovolle patronen (alleen tonen):"
grep -nE 'rm -rf|systemctl (enable|start)|apt(-get)? (install|remove|purge)|git clone|wget |curl |/etc/|User=root|chmod|sed -i' "$TMP/install.sh" | head -60 | cut -c1-170 >&2 || true
ok "Klaar. Er is niets uitgevoerd of geïnstalleerd."
