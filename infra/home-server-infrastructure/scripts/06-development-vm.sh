#!/usr/bin/env bash
# 06 — Ontwikkel-VM (Ubuntu Server LTS) via cloud-init-template. STANDAARD DRY-RUN.
usage(){ cat <<'U'
Gebruik: HSI_CONFIG=~/hsi.env ./06-development-vm.sh --image <ubuntu-cloudimg-amd64.img> --sha256 <hash> [--uitvoeren]
  --image   officiële Ubuntu cloud-image (LTS) die je zelf downloadt van cloud-images.ubuntu.com
  --sha256  controlesom uit het bijbehorende SHA256SUMS-bestand
Maakt (1) een template (DEV_TEMPLATE_VMID) en (2) een kloon (DEV_VMID) op BRIDGE_DEV met cloud-init: beheeraccount ADMIN_USER met jouw SSH-sleutel,
GEEN wachtwoord, GEEN sudo voor de AI-accounts. Zonder bestaande VM-ID's te overschrijven. Hergebruik: kloon de template opnieuw voor nieuwe omgevingen.
Rollback: `qm destroy <id>` van de nieuwe VM (alleen handmatig); niets anders wordt gewijzigd.
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; IMG=""; SHA=""
while [ $# -gt 0 ]; do case "$1" in --image) IMG="${2:?}"; shift;; --sha256) SHA="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner; need_root; need_cmd qm "alleen op Proxmox"
for v in DEV_TEMPLATE_VMID DEV_VMID PVE_STORAGE_VM BRIDGE_DEV DEV_RAM_MB DEV_CORES DEV_DISK_GB ADMIN_USER ADMIN_SSH_PUBKEY_FILE; do need_var "$v"; done
[ -r "$IMG" ] || die "Image niet gevonden: $IMG"; [ -r "$ADMIN_SSH_PUBKEY_FILE" ] || die "SSH-sleutel niet leesbaar: $ADMIN_SSH_PUBKEY_FILE"
grep -qE '^(ssh-ed25519|ssh-rsa|ecdsa-sha2) ' "$ADMIN_SSH_PUBKEY_FILE" || die "Dat is geen publieke SSH-sleutel (.pub)"
refuse_inline_secrets "$ADMIN_USER" "$ADMIN_SSH_PUBKEY_FILE"
[ "$(sha256sum "$IMG" | awk '{print $1}')" = "$SHA" ] || nogo "Controlesom van het image klopt niet"
for id in "$DEV_TEMPLATE_VMID" "$DEV_VMID"; do qm status "$id" >/dev/null 2>&1 && nogo "VM-ID $id bestaat al: kies vrije ID's."; done
[ "$DEV_RAM_MB" -ge 4096 ] || warn "Claude Code vraagt minstens 4 GB RAM (officiële systeemeisen); met Docker/Playwright en twee AI-tools tegelijk is 6 GB+ realistischer."
confirm "Template $DEV_TEMPLATE_VMID en VM $DEV_VMID worden aangemaakt op $PVE_STORAGE_VM (netwerk $BRIDGE_DEV, geen toegang tot het LAN)."
SNIP=/var/lib/vz/snippets; run mkdir -p "$SNIP"
run_sh "sed -e 's#__ADMIN_USER__#$ADMIN_USER#' -e \"s#__ADMIN_KEY__#\$(cat '$ADMIN_SSH_PUBKEY_FILE')#\" '$DIR/../cloud-init/user-data.yaml' > '$SNIP/hsi-dev-user.yaml'"
run qm create "$DEV_TEMPLATE_VMID" --name ubuntu-lts-template --ostype l26 --machine q35 --memory 2048 --cores 2 --net0 "virtio,bridge=$BRIDGE_DEV" --scsihw virtio-scsi-pci
run qm importdisk "$DEV_TEMPLATE_VMID" "$IMG" "$PVE_STORAGE_VM"
run_sh "qm set $DEV_TEMPLATE_VMID --scsi0 \$(qm config $DEV_TEMPLATE_VMID | awk -F': ' '/^unused0/{print \$2}') --ide2 $PVE_STORAGE_VM:cloudinit --boot order=scsi0 --serial0 socket --vga serial0 --agent enabled=1"
run qm template "$DEV_TEMPLATE_VMID"
run qm clone "$DEV_TEMPLATE_VMID" "$DEV_VMID" --name dev-ai --full 1
run qm set "$DEV_VMID" --memory "$DEV_RAM_MB" --cores "$DEV_CORES" --balloon 0 --cicustom "user=local:snippets/hsi-dev-user.yaml" --ipconfig0 ip=dhcp --onboot 1
run qm resize "$DEV_VMID" scsi0 "${DEV_DISK_GB}G"
warn "VM niet gestart. Start pas na GO uit fase 12. Daarna: SSH als $ADMIN_USER (via Tailscale of de console), dan scripts/07-development-bootstrap.sh in de VM."
summary
