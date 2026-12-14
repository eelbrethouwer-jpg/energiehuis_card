#!/usr/bin/env bash
# 04 — Proxmox-basisinstellingen. STANDAARD DRY-RUN. Raakt het bestaande beheernetwerk (vmbr0) NIET aan en formatteert/verwijdert geen schijven.
usage(){ cat <<'U'
Gebruik: HSI_CONFIG=~/hsi.env ./04-proxmox-setup.sh [--uitvoeren] [--ja]
Stappen (elk idempotent):
  1. Repository's: enterprise-repo uitschakelen, no-subscription inschakelen (alleen als je geen abonnement hebt) - nu niet automatisch gewijzigd zonder --uitvoeren
  2. Hulppakketten: lm-sensors, smartmontools, usbutils, ethtool, tmux
  3. Geïsoleerd ontwikkelnetwerk (bridge uit BRIDGE_DEV, NAT naar internet) als APART bestand; vmbr0 wordt niet aangepast
  4. Proxmox-firewall-regels: ontwikkelnetwerk mag NIET naar het LAN en niet naar Proxmox-beheer
  5. Back-upinstellingen: controle dat PVE_STORAGE_BACKUP bestaat en NIET de systeemschijf is
Rollback: zie docs/07-ROLLBACK.md (verwijder /etc/network/interfaces.d/hsi-dev.cfg en `ifreload -a`; herstel de .hsi-bak-bestanden).
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; load_config; mode_banner
need_root; need_cmd pveversion "alleen op Proxmox"; need_var BRIDGE_DEV; need_var DEV_SUBNET; need_var PVE_STORAGE_BACKUP; need_var BRIDGE_PROD
case "$DEV_SUBNET" in */24) ;; *) die "DEV_SUBNET moet een /24 zijn, bijv. 10.20.30.0/24 (kies een range die niet op je LAN voorkomt)";; esac
base="${DEV_SUBNET%.*}"; gw="${base}.1"
# 1. Controle opslag: back-ups niet op de systeemschijf
rootdev="$(findmnt -no SOURCE / | sed 's/\[.*//')"; log "Systeem-root staat op: $rootdev"
if pvesm status 2>/dev/null | awk 'NR>1{print $1}' | grep -qx "$PVE_STORAGE_BACKUP"; then ok "Back-upopslag $PVE_STORAGE_BACKUP bestaat"; else nogo "Back-upopslag $PVE_STORAGE_BACKUP bestaat niet (maak die eerst in Proxmox)"; fi
path="$(pvesm path "${PVE_STORAGE_BACKUP}:backup/x" 2>/dev/null | sed 's#/backup/x$##' || true)"
[ -n "$path" ] && [ "$(df --output=source "$path" 2>/dev/null | tail -1)" = "$(df --output=source / | tail -1)" ] && warn "Back-upopslag lijkt op dezelfde schijf als het systeem: dat beschermt NIET tegen een schijfdefect (NO-GO voor productie)."
# 2. Pakketten
run apt-get update
run apt-get install -y lm-sensors smartmontools usbutils ethtool tmux
# 3. Ontwikkelnetwerk (apart bestand; bestaand netwerk onaangeroerd)
CFG=/etc/network/interfaces.d/hsi-dev.cfg
if [ -e "$CFG" ] && grep -q "^auto $BRIDGE_DEV\$" "$CFG"; then ok "Ontwikkelbridge staat al in $CFG (idempotent)"; else
  if grep -rqs "iface $BRIDGE_DEV " /etc/network/interfaces /etc/network/interfaces.d 2>/dev/null; then die "$BRIDGE_DEV bestaat al elders: kies een andere naam of controleer handmatig."; fi
  confirm "Er wordt $CFG aangemaakt (nieuwe bridge $BRIDGE_DEV, $gw/24, NAT). Het beheernetwerk $BRIDGE_PROD blijft ongewijzigd. Houd een tweede toegang (console) bij de hand."
  run_sh "cat > $CFG <<EOF2
auto $BRIDGE_DEV
iface $BRIDGE_DEV inet static
    address $gw/24
    bridge-ports none
    bridge-stp off
    bridge-fd 0
    post-up   echo 1 > /proc/sys/net/ipv4/ip_forward
    post-up   iptables -t nat -A POSTROUTING -s $DEV_SUBNET -o $BRIDGE_PROD -j MASQUERADE
    post-down iptables -t nat -D POSTROUTING -s $DEV_SUBNET -o $BRIDGE_PROD -j MASQUERADE
EOF2"
  run ifreload -a
fi
# 4. Firewall: ontwikkelnetwerk mag niet naar het LAN of naar de host
FW=/etc/pve/firewall/cluster.fw
log "Firewallvoorstel (handmatig te controleren in de Proxmox-GUI onder Datacenter → Firewall): blokkeer $DEV_SUBNET → RFC1918 behalve $gw (DNS/NTP) en sta uitgaand internet toe."
cat <<RULES | tee -a "$LOG_FILE" >&2
  [RULES]
  OUT DROP -source $DEV_SUBNET -dest 10.0.0.0/8 -log nolog
  OUT DROP -source $DEV_SUBNET -dest 172.16.0.0/12 -log nolog
  OUT DROP -source $DEV_SUBNET -dest 192.168.0.0/16 -log nolog
RULES
warn "Deze regels worden NIET automatisch geschreven: een fout kan je buitensluiten. Voeg ze toe via de GUI en test met scripts/10-security-validation.sh."
summary
