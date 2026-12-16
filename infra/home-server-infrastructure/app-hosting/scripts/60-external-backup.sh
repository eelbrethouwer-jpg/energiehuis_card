#!/usr/bin/env bash
# 60 — Periodieke externe VM-back-up (Proxmox-host) naar een los aangesloten HDD. STANDAARD DRY-RUN. Formatteert, partitioneert en wist NIETS.
usage(){ cat <<'U'
Gebruik (op de Proxmox-host, als root): HSI_CONFIG=~/hsi.env ./60-external-backup.sh --mount <koppelpunt> --storage <pve-opslag-id> --vmids "100 101 102 103" [--keep-last 2] [--min-free-gb 60] [--uitvoeren]
Voorcontrole (anders NO-GO): schijf is een koppelpunt, bevat het markerbestand `.hsi-backup-disk` (door Eelco aangemaakt: zo wordt nooit een verkeerde schijf beschreven), voldoende vrije ruimte,
PVE-opslag bestaat en is `is_mountpoint`, geen andere vzdump loopt. Uitvoering: `vzdump --mode snapshot --compress zstd --prune-backups keep-last=N` (alleen binnen DEZE opslag),
daarna `zstd -t` op de nieuwe archieven, een export van de host-configuratie (/etc/pve, netwerk) naar de schijf en een samenvatting. Ontkoppelen en loskoppelen doet Eelco.
U
}
DIR="$(cd "$(dirname "$0")/../../scripts" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; MNT=""; STORE=""; VMIDS=""; KEEP=2; MINGB=60
while [ $# -gt 0 ]; do case "$1" in --mount) MNT="${2:?}"; shift;; --storage) STORE="${2:?}"; shift;; --vmids) VMIDS="${2:?}"; shift;; --keep-last) KEEP="${2:?}"; shift;; --min-free-gb) MINGB="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner
: "${VZDUMP_BIN:=vzdump}" "${PVESM_BIN:=pvesm}" "${MOUNTPOINT_BIN:=mountpoint}"
[ -n "$MNT" ] && [ -n "$STORE" ] && [ -n "$VMIDS" ] || die "--mount, --storage en --vmids zijn verplicht (geen aannames)"
[[ "$KEEP" =~ ^[1-9][0-9]?$ ]] || die "--keep-last moet 1–99 zijn"; [[ "$MINGB" =~ ^[0-9]+$ ]] || die "--min-free-gb moet een getal zijn"
IFS=" " read -ra VMS <<<"$VMIDS"   # (IFS in common.sh is bewust zonder spatie)
[ "${#VMS[@]}" -ge 1 ] || die "Geen VM-ID's opgegeven"
for v in "${VMS[@]}"; do [[ "$v" =~ ^[0-9]{3,9}$ ]] || die "Ongeldig VM-ID: $v"; done
"$MOUNTPOINT_BIN" -q "$MNT" || nogo "$MNT is geen koppelpunt: schijf niet aangesloten/gekoppeld (zo schrijven we nooit per ongeluk naar de systeemschijf)."
[ -f "$MNT/.hsi-backup-disk" ] || nogo "Markerbestand $MNT/.hsi-backup-disk ontbreekt: onbekende schijf. Eelco maakt dit bestand eenmalig aan op de bedoelde back-upschijf."
free_gb="$(df -Pk "$MNT" | awk 'NR==2{printf "%d",$4/1024/1024}')"; [ "$free_gb" -ge "$MINGB" ] || nogo "Te weinig vrije ruimte op $MNT: ${free_gb} GB < ${MINGB} GB."
"$PVESM_BIN" status 2>/dev/null | awk '{print $1}' | grep -qx "$STORE" || nogo "PVE-opslag '$STORE' bestaat niet."
if pgrep -x vzdump >/dev/null 2>&1; then nogo "Er loopt al een vzdump."; fi
ok "Voorcontrole geslaagd: $MNT gekoppeld, markerbestand aanwezig, ${free_gb} GB vrij, opslag '$STORE' bekend."
for v in "${VMS[@]}"; do run "$VZDUMP_BIN" "$v" --storage "$STORE" --mode snapshot --compress zstd --prune-backups "keep-last=$KEEP" --notes-template '{{guestname}} {{vmid}}'; done
if [ "$APPLY" = 1 ]; then
  ts="$(date -u +%Y%m%d-%H%M%S)"; hc="$MNT/hostconfig"; mkdir -p "$hc"; umask 077
  tar -C / -czf "$hc/pve-host-$ts.tar.gz" etc/pve etc/network/interfaces etc/hosts 2>/dev/null || warn "Export host-configuratie gedeeltelijk mislukt"
  newest="$(find "$MNT" -name 'vzdump-qemu-*.zst' -mmin -240 2>/dev/null | sort)"
  [ -n "$newest" ] || bad "Geen nieuwe back-uparchieven gevonden op $MNT"
  while IFS= read -r f; do [ -n "$f" ] || continue; if zstd -t -q "$f"; then ok "archief leesbaar: $(basename "$f")"; else bad "archief BESCHADIGD: $f"; fi; done <<<"$newest"
  { echo "back-up $ts"; echo "$newest"; df -h "$MNT" | tail -1; } > "$MNT/LAATSTE-BACKUP.txt"
  ok "Klaar. Eelco: ontkoppel de schijf (umount $MNT) en maak hem pas daarna los."
fi
summary
