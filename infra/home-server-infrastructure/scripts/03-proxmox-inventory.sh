#!/usr/bin/env bash
# 03 — Proxmox-inventarisatie (ALLEEN LEZEN). Draai op de Proxmox-host nadat Proxmox is geïnstalleerd, én (zonder Proxmox-commando's)
# desgewenst vanaf een Linux-live-USB vóór de installatie om de hardware te controleren.
usage(){ cat <<'U'
Gebruik: ./03-proxmox-inventory.sh [--uitvoer-map <map>]
Leest hardware, opslag, netwerk en bestaande VM's uit en schrijft een rapport. Wijzigt niets.
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
OUT="$HOME/hsi-reports"
parse_common_args "$@"; set -- "${ARGS[@]:-}"
while [ $# -gt 0 ]; do case "$1" in --uitvoer-map) OUT="${2:?map}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
mkdir -p "$OUT"; REPORT="$OUT/proxmox-inventaris-$(date +%Y%m%d-%H%M).txt"
sec(){ printf '\n=== %s ===\n' "$1" | tee -a "$REPORT"; }
cap(){ "$@" 2>&1 | tee -a "$REPORT" || true; }
log "Alleen lezen. Rapport: $REPORT"
sec "Systeem"; cap uname -a; command -v pveversion >/dev/null && cap pveversion || warn "pveversion ontbreekt (geen Proxmox? dan is dit alleen een hardwarecontrole)"
[ -d /sys/firmware/efi ] && echo "Opstartmodus: UEFI" | tee -a "$REPORT" || echo "Opstartmodus: Legacy BIOS" | tee -a "$REPORT"
sec "Processor en virtualisatie"; cap lscpu
if grep -Eq '(vmx|svm)' /proc/cpuinfo; then ok "Hardwarevirtualisatie (vmx/svm) aanwezig"; else bad "Geen vmx/svm: virtualisatie staat uit in de BIOS of ontbreekt"; fi
if [ -e /sys/kernel/iommu_groups/0 ] || ls /sys/kernel/iommu_groups/* >/dev/null 2>&1; then ok "IOMMU-groepen aanwezig (PCI-passthrough mogelijk)"; else warn "Geen IOMMU-groepen (alleen nodig voor PCI-passthrough; USB-passthrough werkt ook zonder)"; fi
sec "Geheugen"; cap free -h; cap grep -E 'MemTotal|SwapTotal' /proc/meminfo
sec "Schijven (alleen lezen; er wordt NIETS gewijzigd)"; cap lsblk -o NAME,SIZE,TYPE,ROTA,MODEL,TRAN,FSTYPE,MOUNTPOINTS
if command -v smartctl >/dev/null; then for d in $(lsblk -dno NAME,TYPE | awk '$2=="disk"{print $1}'); do sec "SMART /dev/$d"; cap smartctl -H -A "/dev/$d"; done; else warn "smartmontools ontbreekt: schijfgezondheid niet gecontroleerd (apt install smartmontools)"; fi
sec "Netwerk"; cap ip -br addr; cap ip route; for n in /sys/class/net/*; do i=$(basename "$n"); [ "$i" = lo ] || { command -v ethtool >/dev/null && cap ethtool "$i" | grep -E 'Speed|Link detected' || true; }; done
sec "USB-apparaten (voor passthrough van o.a. Zigbee/Z-Wave)"; command -v lsusb >/dev/null && cap lsusb || warn "lsusb ontbreekt (apt install usbutils)"
sec "Temperaturen"; command -v sensors >/dev/null && cap sensors || warn "lm-sensors niet geïnstalleerd: temperaturen niet beschikbaar"
if command -v qm >/dev/null; then sec "Proxmox: VM's en containers"; cap qm list; command -v pct >/dev/null && cap pct list; sec "Proxmox: opslag"; cap pvesm status; fi
sec "Stroom/UPS"; command -v upsc >/dev/null && cap upsc -l || echo "Geen UPS-software gevonden (aanbevolen: UPS met nette afsluiting)" | tee -a "$REPORT"
sec "Controle"; echo "Rapport bevat hardwareserienummers van schijven (via SMART) en netwerkadressen: controleer voordat je deelt." | tee -a "$REPORT"
summary
