#!/usr/bin/env bash
# Test van 60-external-backup.sh met stubs (geen echte Proxmox, geen echte schijf; zstd is een stub: archief is 'goed' als het met GOOD begint).
set -Eeuo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; S="$HERE/scripts/60-external-backup.sh"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
pass(){ echo "PASS  $*"; }; failx(){ echo "FAIL  $*"; exit 1; }
want(){ local w="$1"; shift; set +e; "$@" >"$T/o.txt" 2>&1; local rc=$?; set -e; [ "$rc" = "$w" ] || { cat "$T/o.txt"; failx "verwacht exit $w, kreeg $rc: $*"; }; }
mkdir -p "$T/bin" "$T/mnt"; export HSI_LOG_DIR="$T/log"
cat > "$T/bin/mountpoint" <<'S'
#!/bin/sh
[ -f "$STUB_MOUNTED" ]
S
cat > "$T/bin/findmnt" <<'S'
#!/bin/sh
# findmnt -no SOURCE|UUID --target <pad>
case "$2" in SOURCE) if [ "$4" = "/" ]; then echo "${STUB_SRC_ROOT:-/dev/sda1}"; else echo "${STUB_SRC_MNT:-/dev/sdb1}"; fi;; UUID) echo "${STUB_UUID:-AAAA-1111}";; esac
S
cat > "$T/bin/pvesm" <<'S'
#!/bin/sh
case "$1" in
  status) echo "Name Type Status"; echo "usbdisk dir active"; echo "local dir active";;
  prune-backups) echo "$@" >> "$STUB_PRUNELOG";;
esac
S
cat > "$T/bin/vzdump" <<'S'
#!/bin/sh
echo "$@" >> "$STUB_LOG"; v="$1"; mkdir -p "$STUB_MNT/dump"; printf '%s' "${STUB_ARCHIVE:-GOOD}-$v" > "$STUB_MNT/dump/vzdump-qemu-$v-$(date +%s%N).vma.zst"
S
cat > "$T/bin/zstd" <<'S'
#!/bin/sh
f="$3"; case "$(head -c4 "$f")" in GOOD) exit 0;; *) echo "stub: beschadigd" >&2; exit 1;; esac
S
chmod +x "$T/bin/"*; export PATH="$T/bin:$PATH" VZDUMP_BIN="$T/bin/vzdump" PVESM_BIN="$T/bin/pvesm" MOUNTPOINT_BIN="$T/bin/mountpoint" FINDMNT_BIN="$T/bin/findmnt" STUB_LOG="$T/vzdump.log" STUB_PRUNELOG="$T/prune.log" STUB_MOUNTED="$T/mounted" STUB_MNT="$T/mnt" STORAGE_CFG="$T/storage.cfg"
cfg(){ printf 'dir: local\n\tpath /var/lib/vz\n\tcontent iso,vztmpl\n\ndir: usbdisk\n\tpath %s\n\tcontent %s\n\tis_mountpoint %s\n\tprune-backups keep-last=1\n' "${1:-$T/mnt}" "${2:-backup}" "${3:-1}" > "$T/storage.cfg"; }
A=(--mount "$T/mnt" --storage usbdisk --vmids "100 103" --min-free-gb 1)
cfg
want 2 bash "$S" "${A[@]}" --uitvoeren; pass "niet gekoppeld = NO-GO"
touch "$T/mounted"
STUB_SRC_MNT=/dev/sda1 want 2 bash "$S" "${A[@]}" --uitvoeren; pass "koppelpunt zit op hetzelfde apparaat als het systeem = NO-GO"
want 2 bash "$S" "${A[@]}" --uitvoeren; pass "geen markerbestand (onbekende schijf) = NO-GO"
echo "dit is een leeg markerbestand" > "$T/mnt/.hsi-backup-disk"; want 2 bash "$S" "${A[@]}" --uitvoeren; pass "marker zonder UUID = NO-GO"
echo "UUID=ZZZZ-9999" > "$T/mnt/.hsi-backup-disk"; want 2 bash "$S" "${A[@]}" --uitvoeren; grep -q "UUID-mismatch" "$T/o.txt" && pass "UUID van marker ≠ UUID van de gekoppelde schijf (gekopieerd markerbestand) = NO-GO"
echo "UUID=AAAA-1111" > "$T/mnt/.hsi-backup-disk"
cfg /ergens/anders; want 2 bash "$S" "${A[@]}" --uitvoeren; grep -q "wijst naar" "$T/o.txt" && pass "PVE-opslag wijst naar een ander pad = NO-GO"
cfg "$T/mnt" iso,vztmpl; want 2 bash "$S" "${A[@]}" --uitvoeren; pass "PVE-opslag zonder content 'backup' = NO-GO"
cfg "$T/mnt" backup 0; want 2 bash "$S" "${A[@]}" --uitvoeren; grep -q is_mountpoint "$T/o.txt" && pass "PVE-opslag zonder is_mountpoint = NO-GO"
cfg; want 2 bash "$S" --mount "$T/mnt" --storage bestaatniet --vmids "100" --min-free-gb 1 --uitvoeren; pass "onbekende PVE-opslag = NO-GO"
want 2 bash "$S" --mount "$T/mnt" --storage local --vmids "100" --min-free-gb 1 --uitvoeren; pass "verkeerde opslag (local: ander pad, geen backup) = NO-GO"
want 2 bash "$S" --mount "$T/mnt" --storage usbdisk --vmids "100" --min-free-gb 99999999 --uitvoeren; pass "te weinig vrije ruimte = NO-GO"
want 3 bash "$S" --mount "$T/mnt" --storage usbdisk --vmids "100;rm -rf /" --uitvoeren; pass "ongeldig VM-ID (injectie) wordt geweigerd"
want 3 bash "$S" "${A[@]}" --keep-last 2 --uitvoeren; pass "--keep-last zonder --prune wordt geweigerd (opruimen nooit impliciet)"
want 3 bash "$S" "${A[@]}" --prune --keep-last 1 --uitvoeren; pass "--prune met keep-last 1 wordt geweigerd (minimaal 2)"
bash "$S" "${A[@]}" >"$T/dry.txt" 2>&1; [ ! -s "$T/vzdump.log" ] && grep -q "dry-run" "$T/dry.txt" && pass "dry-run voert vzdump niet uit"
bash "$S" "${A[@]}" --uitvoeren >"$T/run.txt" 2>&1 || { cat "$T/run.txt"; failx "uitvoering faalde"; }
[ "$(wc -l < "$T/vzdump.log")" = 2 ] && grep -q "keep-all=1" "$T/vzdump.log" && ! grep -q "keep-last" "$T/vzdump.log" && grep -q "snapshot" "$T/vzdump.log" && pass "uitvoering: vzdump per VM met keep-all=1 (overschrijft de retentie van de opslag; de back-up verwijdert niets)"
[ -f "$T/mnt/LAATSTE-BACKUP.txt" ] && [ "$(grep -c 'vzdump-qemu' "$T/mnt/LAATSTE-BACKUP.txt")" = 2 ] && pass "samenvatting bevat een geverifieerd archief per VM"
grep -q "dry-run" "$T/prune.log" && ! grep -vq -- "--dry-run" "$T/prune.log" && pass "zonder --prune: opruimen alleen als dry-run getoond, niets verwijderd"
: > "$T/prune.log"; bash "$S" "${A[@]}" --prune --keep-last 3 --uitvoeren >"$T/run2.txt" 2>&1 || { cat "$T/run2.txt"; failx "prune-run faalde"; }
grep -q -- "--keep-last 3" "$T/prune.log" && grep -vq -- "--dry-run" "$T/prune.log" && pass "met --prune --keep-last 3: pas na verificatie echt opruimen, per VM beperkt (--vmid)"
: > "$T/prune.log"; STUB_ARCHIVE=KAPOT bash "$S" "${A[@]}" --prune --keep-last 3 --uitvoeren >"$T/run3.txt" 2>&1 && failx "beschadigd archief moest als fout eindigen"; ! grep -vq -- "--dry-run" "$T/prune.log" && pass "beschadigd nieuw archief: er wordt NIETS opgeruimd en de run faalt"
! grep -qE "mkfs|wipefs|sgdisk|dd if=|cryptsetup|parted" "$S" && pass "script bevat geen schijfbewerkingen"
echo "== KLAAR =="
