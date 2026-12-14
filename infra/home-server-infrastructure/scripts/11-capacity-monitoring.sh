#!/usr/bin/env bash
# 11 — Lichte capaciteitsmonitoring (systemd-timer + CSV). STANDAARD DRY-RUN. Host-modus (Proxmox) of gast-modus (in een VM).
usage(){ cat <<'U'
Gebruik: sudo ./11-capacity-monitoring.sh --modus host|gast [--pve-node <naam>] [--uitvoer-map <map>] [--uitvoeren]
  host: samplet de Proxmox-host + per-VM-gegevens (pvesh). gast: samplet de VM zelf.
  Rapport: python3 /usr/local/lib/hsi/capacity-report.py <uitvoer-map> --dagen 14
Verwijderen: systemctl disable --now hsi-capacity.timer; rm /etc/systemd/system/hsi-capacity.* /usr/local/lib/hsi -r (de CSV's blijven staan).
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; MODUS=""; NODE=""; OUT="/var/lib/hsi-capacity"
while [ $# -gt 0 ]; do case "$1" in --modus) MODUS="${2:?}"; shift;; --pve-node) NODE="${2:?}"; shift;; --uitvoer-map) OUT="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
mode_banner; need_root; need_cmd python3 "apt install python3"; need_cmd systemctl "systemd vereist"
case "$MODUS" in host) [ -n "$NODE" ] || die "--pve-node is verplicht in host-modus (geen aanname)";; gast) NODE="";; *) die "--modus host of gast is verplicht";; esac
run install -d -m 0755 /usr/local/lib/hsi "$OUT"
run install -m 0755 "$DIR/lib/capacity-sample.sh" /usr/local/lib/hsi/capacity-sample.sh
run install -m 0755 "$DIR/lib/capacity-report.py" /usr/local/lib/hsi/capacity-report.py
run_sh "cat > /etc/systemd/system/hsi-capacity.service <<EOF2
[Unit]
Description=Lichte capaciteitssampler (Home Server Infrastructure)
[Service]
Type=oneshot
ExecStart=/usr/local/lib/hsi/capacity-sample.sh $OUT $NODE
Nice=19
IOSchedulingClass=idle
EOF2"
run_sh "cat > /etc/systemd/system/hsi-capacity.timer <<EOF2
[Unit]
Description=Capaciteitssampler elke minuut
[Timer]
OnBootSec=1min
OnUnitActiveSec=1min
AccuracySec=5s
[Install]
WantedBy=timers.target
EOF2"
run systemctl daemon-reload; run systemctl enable --now hsi-capacity.timer
log "Meet minimaal 14 dagen; draai tijdens de meetperiode ook zware taken (builds, Playwright, Claude Code + Codex tegelijk). Buildtijden/testtijden: zie docs/08-CAPACITEIT.md (hsi-timeit)."
summary
