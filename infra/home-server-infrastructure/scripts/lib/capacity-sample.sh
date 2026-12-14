#!/usr/bin/env bash
# Lichte sampler (elke minuut via systemd-timer). Schrijft één CSV-regel; leest alleen /proc en /sys. Geen zware monitoringstack.
# Gebruik: capacity-sample.sh <uitvoermap> [pve-node]   (pve-node alleen op de Proxmox-host: dan ook per-VM-gegevens via pvesh)
set -u
OUT="${1:?uitvoermap}"; NODE="${2:-}"; mkdir -p "$OUT"; ST="$OUT/.state"; CSV="$OUT/samples.csv"; VM="$OUT/vms.csv"
now=$(date +%s)
read -r _ u n s idle iow irq sirq st _ < /proc/stat; tot=$((u+n+s+idle+iow+irq+sirq+st)); busy=$((tot-idle-iow))
disk=0; wr=0; rd=0; for d in $(lsblk -dno NAME,TYPE 2>/dev/null | awk '$2=="disk"{print $1}'); do l=$(grep -E " $d " /proc/diskstats | head -1); [ -n "$l" ] && { rd=$((rd+$(echo "$l"|awk '{print $6}'))); wr=$((wr+$(echo "$l"|awk '{print $10}'))); disk=$((disk+$(echo "$l"|awk '{print $13}'))); }; done
rx=0; tx=0; for i in /sys/class/net/*; do b=$(basename "$i"); case "$b" in lo|tap*|fwbr*|fwpr*|fwln*|veth*) continue;; esac; rx=$((rx+$(cat "$i/statistics/rx_bytes" 2>/dev/null||echo 0))); tx=$((tx+$(cat "$i/statistics/tx_bytes" 2>/dev/null||echo 0))); done
prev_tot=0; prev_busy=0; prev_rd=0; prev_wr=0; prev_io=0; prev_rx=0; prev_tx=0; prev_t=$now; FIRST=1
[ -f "$ST" ] && { . "$ST"; FIRST=0; }
dt=$((now-prev_t)); [ "$dt" -gt 0 ] || dt=1
dtot=$((tot-prev_tot)); cpu=0; [ "$dtot" -gt 0 ] && cpu=$(( (busy-prev_busy)*100/dtot ))
rdmb=$(( (rd-prev_rd)*512/1048576 )); wrmb=$(( (wr-prev_wr)*512/1048576 )); iopct=$(( (disk-prev_io)*100/(dt*1000) ))
rxk=$(( (rx-prev_rx)/1024/dt )); txk=$(( (tx-prev_tx)/1024/dt ))
printf 'prev_tot=%s\nprev_busy=%s\nprev_rd=%s\nprev_wr=%s\nprev_io=%s\nprev_rx=%s\nprev_tx=%s\nprev_t=%s\n' "$tot" "$busy" "$rd" "$wr" "$disk" "$rx" "$tx" "$now" > "$ST"
# De eerste meting heeft geen vorige stand om mee te vergelijken: alleen de stand opslaan.
[ "$FIRST" = 1 ] && exit 0
[ "$iopct" -gt 100 ] && iopct=100
read -r l1 l5 l15 _ < /proc/loadavg
mem_total=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo); mem_av=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
swap_used=$(awk '/SwapTotal/{t=$2}/SwapFree/{f=$2}END{print int((t-f)/1024)}' /proc/meminfo)
psi(){ awk '$1=="some"{for(i=2;i<=NF;i++){split($i,a,"=");if(a[1]=="avg10")print a[2]}}' "/proc/pressure/$1" 2>/dev/null || echo ""; }
pc=$(psi cpu); pm=$(psi memory); pi=$(psi io)
temp=""; if command -v sensors >/dev/null; then temp=$(sensors -u 2>/dev/null | awk '/_input/{if($2>m)m=$2}END{if(m)printf "%.0f",m}'); fi
[ -n "$temp" ] || temp=$(cat /sys/class/thermal/thermal_zone*/temp 2>/dev/null | sort -n | tail -1 | awk '{if($1)printf "%.0f",$1/1000}')
oom=$(journalctl -k --since "-1min" --no-pager 2>/dev/null | grep -ci 'out of memory\|oom-kill' || true)
energy=""; [ -r /sys/class/powercap/intel-rapl:0/energy_uj ] && energy=$(cat /sys/class/powercap/intel-rapl:0/energy_uj)
[ -f "$CSV" ] || echo "ts,load1,load5,load15,cpu_pct,mem_total_mb,mem_avail_mb,swap_used_mb,psi_cpu,psi_mem,psi_io,io_busy_pct,disk_read_mb,disk_write_mb,net_rx_kbs,net_tx_kbs,temp_c,oom_events,rapl_uj" > "$CSV"
echo "$now,$l1,$l5,$l15,$cpu,$mem_total,$mem_av,$swap_used,${pc:-},${pm:-},${pi:-},$iopct,$rdmb,$wrmb,$rxk,$txk,${temp:-},$oom,${energy:-}" >> "$CSV"
if [ -n "$NODE" ] && command -v pvesh >/dev/null; then
  [ -f "$VM" ] || echo "ts,vmid,name,status,cpu_pct,mem_used_mb,mem_max_mb,netin_kbs,netout_kbs" > "$VM"
  pvesh get "/nodes/$NODE/qemu" --output-format json 2>/dev/null | python3 -c 'import sys,json,time
for v in json.load(sys.stdin):
    print(",".join(str(x) for x in [int(time.time()),v.get("vmid"),v.get("name",""),v.get("status",""),round(100*float(v.get("cpu",0)),1),int(v.get("mem",0))//1048576,int(v.get("maxmem",0))//1048576,int(v.get("netin",0))//1024,int(v.get("netout",0))//1024]))' >> "$VM" 2>/dev/null || true
fi
# Rotatie: bewaar maximaal ~40 dagen aan minuutregels.
for f in "$CSV" "$VM"; do [ -f "$f" ] && [ "$(wc -l < "$f")" -gt 70000 ] && tail -n 60000 "$f" > "$f.tmp" && head -1 "$CSV" >/dev/null && { (head -1 "$f"; tail -n 59999 "$f.tmp") > "$f.new"; mv "$f.new" "$f"; rm -f "$f.tmp"; }; done
exit 0
