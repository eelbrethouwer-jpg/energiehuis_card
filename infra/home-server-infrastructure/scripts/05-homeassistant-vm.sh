#!/usr/bin/env bash
# 05 — Home Assistant OS-VM aanmaken (leeg). STANDAARD DRY-RUN. Herstelt zelf GEEN back-up: dat doe je in de HA-onboarding of via Proxmox-herstel.
usage(){ cat <<'U'
Gebruik: HSI_CONFIG=~/hsi.env ./05-homeassistant-vm.sh --image <haos_ova-*.qcow2.xz> --sha256 <hash> [--uitvoeren]
  --image   pad naar het OFFICIËLE HAOS-image (generic-x86-64 .qcow2.xz) dat je zelf hebt gedownload van de Home Assistant-releasepagina
  --sha256  de controlesom van dat bestand (van de releasepagina); zonder overeenkomst stopt het script
Maakt VM met UEFI (OVMF), q35, virtio, 2 GB RAM (HA_RAM_MB), automatisch starten, op BRIDGE_PROD. Gebruikt GEEN bestaand VM-ID.
USB-passthrough (Zigbee/Z-Wave): NIET automatisch; zie het rapport van 03 en docs/03-STAPPENPLAN-MORGEN.md.
Rollback: `qm stop <id> && qm destroy <id> --purge` (alleen jij, handmatig) of laat de VM staan; de oude Windows/VMware-omgeving blijft intact.
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; IMG=""; SHA=""
while [ $# -gt 0 ]; do case "$1" in --image) IMG="${2:?}"; shift;; --sha256) SHA="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner; need_root; need_cmd qm "alleen op Proxmox"; need_cmd xz "apt install xz-utils"
for v in HA_VMID PVE_STORAGE_VM BRIDGE_PROD HA_RAM_MB; do need_var "$v"; done
[ -r "$IMG" ] || die "Image niet gevonden: $IMG"; [ -n "$SHA" ] || die "--sha256 is verplicht"
got="$(sha256sum "$IMG" | awk '{print $1}')"; [ "$got" = "$SHA" ] || nogo "Controlesom komt NIET overeen (gevonden $got). Image niet gebruiken."
ok "Controlesom van het image klopt"
if qm status "$HA_VMID" >/dev/null 2>&1; then nogo "VM-ID $HA_VMID bestaat al ($(qm config "$HA_VMID" | grep -m1 '^name' || true)). Kies een vrij ID; er wordt niets overschreven."; fi
[ "$HA_RAM_MB" -ge 2048 ] || warn "HA met minder dan 2 GB is niet getest"
confirm "VM $HA_VMID wordt aangemaakt op opslag $PVE_STORAGE_VM (leeg, vanuit het officiële image)."
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
run_sh "xz -dk -c '$IMG' > '$WORK/haos.qcow2'"
run qm create "$HA_VMID" --name haos --ostype l26 --machine q35 --bios ovmf --cpu host --cores 2 --memory "$HA_RAM_MB" --balloon 0 --net0 "virtio,bridge=$BRIDGE_PROD" --scsihw virtio-scsi-pci --onboot 1 --description "Home Assistant OS - aangemaakt door 05-homeassistant-vm.sh"
run qm importdisk "$HA_VMID" "$WORK/haos.qcow2" "$PVE_STORAGE_VM"
run_sh "qm set $HA_VMID --efidisk0 $PVE_STORAGE_VM:0,efitype=4m,pre-enrolled-keys=0 --scsi0 \$(qm config $HA_VMID | awk -F': ' '/^unused0/{print \$2}') --boot order=scsi0"
warn "De VM is NIET gestart. Controleer de configuratie (qm config $HA_VMID), voeg zo nodig USB-passthrough toe en start pas na een GO uit fase 10."
summary
