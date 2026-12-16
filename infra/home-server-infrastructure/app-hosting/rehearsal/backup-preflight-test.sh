#!/usr/bin/env bash
# Test van de voorcontroles van 60-external-backup.sh met stubs (geen echte Proxmox, geen echte schijf).
set -Eeuo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; S="$HERE/scripts/60-external-backup.sh"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
pass(){ echo "PASS  $*"; }; failx(){ echo "FAIL  $*"; exit 1; }
want(){ local w="$1"; shift; set +e; "$@" >"$T/o.txt" 2>&1; local rc=$?; set -e; [ "$rc" = "$w" ] || { cat "$T/o.txt"; failx "verwacht exit $w, kreeg $rc"; }; }
mkdir -p "$T/bin" "$T/mnt"; export HSI_LOG_DIR="$T/log"
cat > "$T/bin/mountpoint" <<'S'
#!/bin/sh
[ -f "$STUB_MOUNTED" ]
S
cat > "$T/bin/pvesm" <<'S'
#!/bin/sh
echo "Name Type Status"; echo "usbdisk dir active"; echo "local dir active"
S
cat > "$T/bin/vzdump" <<'S'
#!/bin/sh
echo "$@" >> "$STUB_LOG"
S
chmod +x "$T/bin/"*; export VZDUMP_BIN="$T/bin/vzdump" PVESM_BIN="$T/bin/pvesm" MOUNTPOINT_BIN="$T/bin/mountpoint" STUB_LOG="$T/vzdump.log" STUB_MOUNTED="$T/mounted"
A=(--mount "$T/mnt" --storage usbdisk --vmids "100 103" --min-free-gb 1)
want 2 bash "$S" "${A[@]}" --uitvoeren; pass "niet gekoppeld = NO-GO"
touch "$T/mounted"; want 2 bash "$S" "${A[@]}" --uitvoeren; pass "geen markerbestand (onbekende schijf) = NO-GO"
touch "$T/mnt/.hsi-backup-disk"; want 2 bash "$S" --mount "$T/mnt" --storage usbdisk --vmids "100" --min-free-gb 99999999 --uitvoeren; pass "te weinig vrije ruimte = NO-GO"
want 2 bash "$S" --mount "$T/mnt" --storage bestaatniet --vmids "100" --min-free-gb 1 --uitvoeren; pass "onbekende PVE-opslag = NO-GO"
want 3 bash "$S" --mount "$T/mnt" --storage usbdisk --vmids "100;rm -rf /" --uitvoeren; pass "ongeldig VM-ID (injectie) wordt geweigerd"
bash "$S" "${A[@]}" >"$T/dry.txt" 2>&1; [ ! -s "$T/vzdump.log" ] && grep -q "dry-run" "$T/dry.txt" && pass "dry-run voert vzdump niet uit"
bash "$S" "${A[@]}" --uitvoeren >"$T/run.txt" 2>&1 || true
[ "$(wc -l < "$T/vzdump.log")" = 2 ] && grep -q "keep-last=2" "$T/vzdump.log" && grep -q "snapshot" "$T/vzdump.log" && pass "uitvoering: vzdump per VM met snapshot-modus en retentie keep-last=2"
[ -f "$T/mnt/LAATSTE-BACKUP.txt" ] && pass "samenvatting geschreven; geen formatteer- of wiscommando's in het script"
! grep -qE "mkfs|wipefs|sgdisk|dd if=|cryptsetup|parted" "$S" && pass "script bevat geen schijfbewerkingen"
echo "== KLAAR =="
