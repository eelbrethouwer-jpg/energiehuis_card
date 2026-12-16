#!/usr/bin/env bash
# 40 — VM 103 (app-hosting) op Proxmox voorbereiden. STANDAARD DRY-RUN; alleen op de Proxmox-host; raakt bestaande VM's nooit aan.
usage(){ cat <<'U'
Gebruik: HSI_CONFIG=~/hsi.env ./40-vm103-create.sh --template <vmid van de bestaande Debian cloud-init template> [--ram-mb 1024] [--cores 1]
Kloont een BESTAANDE cloud-init-template (zie 06-development-vm.sh) naar APP_VMID op de productiebridge (gezinsapparaten bereiken de apps via Tailscale),
zet RAM (standaard 1024 MB, uitbreidbaar naar 2048), autostart aan en start de VM NIET. Weigert een bestaand VM-ID.
Vereist in de config: PVE_NODE APP_VMID PVE_STORAGE_VM BRIDGE_PROD (geen aannames). Rollback: `qm destroy <vmid>` (alleen handmatig, alleen de nieuwe VM).
U
}
DIR="$(cd "$(dirname "$0")/../../scripts" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; TPL=""; RAM=1024; CORES=1
while [ $# -gt 0 ]; do case "$1" in --template) TPL="${2:?}"; shift;; --ram-mb) RAM="${2:?}"; shift;; --cores) CORES="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner
for v in PVE_NODE APP_VMID PVE_STORAGE_VM BRIDGE_PROD; do need_var "$v"; done
[ -n "$TPL" ] || die "--template is verplicht"
[[ "$RAM" =~ ^[0-9]+$ && "$RAM" -ge 1024 && "$RAM" -le 2048 ]] || die "RAM moet 1024–2048 MB zijn (opdracht: aanvankelijk 1–2 GB)"
[[ "$CORES" =~ ^[12]$ ]] || die "Cores moeten 1 of 2 zijn"
need_cmd qm "Proxmox-host vereist"
qm status "$APP_VMID" >/dev/null 2>&1 && nogo "VM-ID $APP_VMID bestaat al: nooit overschrijven."
qm status "$TPL" >/dev/null 2>&1 || nogo "Template $TPL bestaat niet."
run qm clone "$TPL" "$APP_VMID" --name apphost --full 1 --storage "$PVE_STORAGE_VM"
run qm set "$APP_VMID" --memory "$RAM" --balloon 0 --cores "$CORES" --onboot 1 --startup order=20,up=60 --net0 "virtio,bridge=$BRIDGE_PROD" --agent enabled=1
run qm resize "$APP_VMID" scsi0 +4G
warn "RAM-budget (12 GB totaal): host ~1,5 + HA 2 + dev 4 + agent-runtime 1 + app-hosting ${RAM} MB (schatting, niet gemeten); beslis via 08-CAPACITEIT.md."
ok "Klaar (VM niet gestart). Volgende stap: console/SSH, daarna 41-vm103-bootstrap.sh IN de VM."
summary
