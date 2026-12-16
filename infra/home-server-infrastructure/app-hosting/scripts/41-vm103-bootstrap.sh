#!/usr/bin/env bash
# 41 — Basis van VM 103 (IN de VM, als root). STANDAARD DRY-RUN. Raakt geen applicatiegegevens aan; maakt geen databases.
usage(){ cat <<'U'
Gebruik: sudo ./41-vm103-bootstrap.sh [--uitvoeren] --node-tarball <node-v22.*-linux-x64.tar.xz> --node-sha256 <hash uit SHASUMS256.txt>
Installeert: caddy, sqlite3, nftables, ca-certificates (Debian-pakketten), Node 22 uit het OFFICIËLE tarball met gecontroleerde SHA-256 (niet de Node 20 van Debian,
niet via een download-naar-shell-pijp), eigen serviceaccounts (planner, homehub; geen shell, geen sudo), mappen met rechten 0750/0700, hulpscripts en timers. Start geen app.
U
}
DIR="$(cd "$(dirname "$0")/../../scripts" && pwd)"; HERE="$(cd "$(dirname "$0")/.." && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; TARBALL=""; SHA=""
while [ $# -gt 0 ]; do case "$1" in --node-tarball) TARBALL="${2:?}"; shift;; --node-sha256) SHA="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner; need_root
: "${APPHOST_ROOT:=/}" "${FP_USER:=planner}" "${HH_USER:=homehub}" "${NODE_DIR:=/opt/node}" "${FP_DATA_DIR:=/var/lib/familie-planner}" "${HH_DATA_DIR:=/var/lib/homehub}" "${APPHOST_BACKUP_DIR:=/var/backups/apphost}"
[ -r "$TARBALL" ] || die "--node-tarball ontbreekt of onleesbaar"; [[ "$SHA" =~ ^[0-9a-f]{64}$ ]] || die "--node-sha256 (64 hex) is verplicht"
[ "$(sha256sum "$TARBALL" | cut -d' ' -f1)" = "$SHA" ] || nogo "SHA-256 van het Node-tarball komt niet overeen: niet installeren."
case "$(basename "$TARBALL")" in node-v22.*|node-v24.*) ;; *) die "Alleen Node 22/24 LTS (de apps vragen ≥ 22.18)";; esac
run apt-get install -y --no-install-recommends caddy sqlite3 nftables ca-certificates
run mkdir -p "$NODE_DIR"; run tar -xJf "$TARBALL" -C "$NODE_DIR" --strip-components=1
for u in "$FP_USER" "$HH_USER"; do id "$u" >/dev/null 2>&1 && ok "Account $u bestaat al" || run useradd --system --no-create-home --shell /usr/sbin/nologin "$u"; done
run install -d -m 0750 -o "$FP_USER" -g "$FP_USER" "$FP_DATA_DIR"; run install -d -m 0750 -o "$HH_USER" -g "$HH_USER" "$HH_DATA_DIR"
run install -d -m 0700 "$APPHOST_BACKUP_DIR"; run install -d -m 0755 /opt/familie-planner /opt/homehub /etc/homehub
for f in apphost-backup apphost-health; do run install -m 0755 "$HERE/scripts/$f.sh" "/usr/local/sbin/$f"; done
for f in familie-planner.service homehub-core.service apphost-backup.service apphost-backup.timer apphost-health.service apphost-health.timer; do run install -m 0644 "$HERE/config/$f" "/etc/systemd/system/$f"; done
run install -m 0644 "$HERE/config/Caddyfile" /etc/caddy/Caddyfile
run_sh "caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile"
warn "Firewall (config/nftables.conf) wordt NIET automatisch geladen: eerst Tailscale/SSH-toegang controleren, anders sluit je jezelf buiten."
ok "Basis klaar. Niets gestart. Volgende: 42-apps-deploy.sh, daarna de IMPORT van gegevens, pas dan starten."
summary
