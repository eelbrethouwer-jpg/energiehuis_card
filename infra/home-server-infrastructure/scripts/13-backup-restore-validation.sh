#!/usr/bin/env bash
# 13 — Back-up- en herstelvalidatie op Proxmox. STANDAARD DRY-RUN. Maakt een back-up van EEN gekozen VM en herstelt die als TEST-VM
# (nieuw ID, netwerk afgekoppeld, niet automatisch gestart). Verwijdert NIETS: de testkopie ruim je zelf op met het getoonde commando.
usage(){ cat <<'U'
Gebruik: HSI_CONFIG=~/hsi.env sudo -E ./13-backup-restore-validation.sh --bron-vmid <id> --test-vmid <vrij id> [--start-geisoleerd] [--uitvoeren]
  --bron-vmid   de VM waarvan je de back-up wilt valideren (bijv. Home Assistant)
  --test-vmid   een NIEUW, vrij VM-ID voor de herstelde testkopie (mag niet bestaan)
  --start-geisoleerd  start de testkopie met afgekoppelde netwerkkaart (kan geen productie bereiken) en controleert of hij opstart
Gebruikt PVE_STORAGE_BACKUP en PVE_STORAGE_VM. Eindoordeel: GO alleen als back-up, integriteit en herstel slagen.
Rollback/opruimen (handmatig): qm stop <test-vmid>; qm destroy <test-vmid> --purge   (alleen die testkopie!)
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; SRC=""; TST=""; ISO=0
while [ $# -gt 0 ]; do case "$1" in --bron-vmid) SRC="${2:?}"; shift;; --test-vmid) TST="${2:?}"; shift;; --start-geisoleerd) ISO=1;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner; need_root; need_cmd vzdump "alleen op Proxmox"; need_var PVE_STORAGE_BACKUP; need_var PVE_STORAGE_VM
[[ "$SRC" =~ ^[0-9]+$ ]] && [[ "$TST" =~ ^[0-9]+$ ]] || die "--bron-vmid en --test-vmid (getallen) zijn verplicht"
[ "$SRC" != "$TST" ] || die "Bron en test mogen niet gelijk zijn"
qm status "$SRC" >/dev/null 2>&1 || die "Bron-VM $SRC bestaat niet"
qm status "$TST" >/dev/null 2>&1 && nogo "Test-VM-ID $TST bestaat al: kies een vrij ID (er wordt niets overschreven)"
confirm "Back-up van VM $SRC naar $PVE_STORAGE_BACKUP en herstel als test-VM $TST (netwerk afgekoppeld)."
run vzdump "$SRC" --storage "$PVE_STORAGE_BACKUP" --mode snapshot --compress zstd
if [ "$APPLY" = 1 ]; then
  dir="$(pvesm path "$PVE_STORAGE_BACKUP:backup/x" | sed 's#/x$##')"
  arch="$(ls -1t "$dir"/vzdump-qemu-"$SRC"-*.vma.zst 2>/dev/null | head -1 || true)"; [ -n "$arch" ] || nogo "Geen back-upbestand gevonden voor VM $SRC in $dir"
  ok "Back-up: $arch ($(du -h "$arch" | cut -f1))"
  zstd -t "$arch" >/dev/null 2>&1 && ok "Archief-integriteit (zstd) in orde" || nogo "Archief is beschadigd"
  qmrestore "$arch" "$TST" --storage "$PVE_STORAGE_VM" --unique 1
  qm set "$TST" --onboot 0 --description "HERSTELTEST van VM $SRC door 13-backup-restore-validation.sh - mag worden verwijderd"
  net="$(qm config "$TST" | awk -F: '/^net0/{print $2}' | sed 's/,link_down=1//')"; [ -n "$net" ] || nogo "Geen net0 in de herstelde VM"
  qm set "$TST" --net0 "${net# },link_down=1"; ok "Herstelde testkopie $TST aangemaakt met AFGEKOPPELDE netwerkkaart"
  if [ "$ISO" = 1 ]; then qm start "$TST"; sleep 90; if [ "$(qm status "$TST" | awk '{print $2}')" = running ]; then ok "Testkopie start en draait na 90 s (zonder netwerk)"; else bad "Testkopie draait niet"; fi; qm stop "$TST" || true; fi
  warn "Opruimen (handmatig, alleen na jouw controle): qm destroy $TST --purge"
else
  log "[dry-run] zou controleren: archief met zstd -t, qmrestore --unique 1 naar $TST, netwerk afgekoppeld, niet automatisch starten."
fi
summary
