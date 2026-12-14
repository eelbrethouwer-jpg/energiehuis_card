#!/usr/bin/env python3
"""Samenvatting van de capaciteitsmetingen (alleen lezen). Gebruik: capacity-report.py <uitvoermap> [--dagen N]"""
import csv, sys, statistics, time, os
d = sys.argv[1]; days = int(sys.argv[sys.argv.index('--dagen') + 1]) if '--dagen' in sys.argv else 14
def pct(xs, p):
    xs = sorted(xs); 
    return xs[min(len(xs) - 1, int(len(xs) * p / 100))] if xs else None
def col(rows, k, cast=float):
    out = []
    for r in rows:
        try: out.append(cast(r[k]))
        except (KeyError, ValueError, TypeError): pass
    return out
f = os.path.join(d, 'samples.csv')
if not os.path.exists(f): sys.exit('Geen samples.csv in ' + d)
rows = [r for r in csv.DictReader(open(f)) if r.get('ts', '').isdigit()]
cut = time.time() - days * 86400; rows = [r for r in rows if int(r['ts']) >= cut]
if not rows: sys.exit('Geen metingen in de gekozen periode')
span = (int(rows[-1]['ts']) - int(rows[0]['ts'])) / 86400
print(f"Metingen: {len(rows)} over {span:.1f} dagen")
if span < 13.5: print(f"LET OP: minder dan 14 dagen ({span:.1f}); het advies is dan voorlopig.")
def line(name, k, unit='', hi_is_bad=True):
    xs = col(rows, k)
    if not xs: print(f"{name:28s} geen gegevens"); return
    print(f"{name:28s} p50={pct(xs,50):.1f}{unit} p95={pct(xs,95):.1f}{unit} p99={pct(xs,99):.1f}{unit} max={max(xs):.1f}{unit}")
line('CPU-gebruik', 'cpu_pct', '%'); line('Load (1 min)', 'load1'); line('Load (15 min)', 'load15')
line('Beschikbaar RAM', 'mem_avail_mb', ' MB', False); line('Swap gebruikt', 'swap_used_mb', ' MB')
line('PSI cpu (avg10)', 'psi_cpu'); line('PSI geheugen (avg10)', 'psi_mem'); line('PSI io (avg10)', 'psi_io')
line('Schijf bezig', 'io_busy_pct', '%'); line('Schijf lezen', 'disk_read_mb', ' MB/min'); line('Schijf schrijven', 'disk_write_mb', ' MB/min')
line('Netwerk in', 'net_rx_kbs', ' KB/s'); line('Netwerk uit', 'net_tx_kbs', ' KB/s'); line('Temperatuur', 'temp_c', ' °C')
oom = sum(col(rows, 'oom_events', int)); print(f"{'OOM-events (totaal)':28s} {oom}")
rapl = col(rows, 'rapl_uj', int)
if len(rapl) > 2 and rapl[-1] > rapl[0]:
    dt = int(rows[-1]['ts']) - int(rows[0]['ts']); w = (rapl[-1] - rapl[0]) / 1e6 / dt
    print(f"{'Gemiddeld CPU-pakketvermogen':28s} ~{w:.1f} W (alleen processor via RAPL; geen wandstopcontactmeting)")
else: print(f"{'Stroomverbruik':28s} niet uitleesbaar: meet met een stekkermeter")
vm = os.path.join(d, 'vms.csv')
if os.path.exists(vm):
    print('\nPer VM:'); per = {}
    for r in csv.DictReader(open(vm)):
        if r.get('ts', '').isdigit() and int(r['ts']) >= cut: per.setdefault((r['vmid'], r['name']), []).append(r)
    for (vid, name), rs in sorted(per.items()):
        mem = col(rs, 'mem_used_mb'); mx = col(rs, 'mem_max_mb'); cpu = col(rs, 'cpu_pct'); up = sum(1 for r in rs if r['status'] == 'running') / len(rs) * 100
        print(f"  {vid:>5} {name:20s} beschikbaar {up:5.1f}% | RAM p95 {pct(mem,95):.0f}/{max(mx):.0f} MB | CPU p95 {pct(cpu,95):.0f}%")
# Heuristisch advies (indicatief; zie docs/08-CAPACITEIT.md)
memav = col(rows, 'mem_avail_mb'); sw = col(rows, 'swap_used_mb'); cpu95 = pct(col(rows, 'cpu_pct'), 95) or 0; psi = pct(col(rows, 'psi_mem'), 95) or 0
adv = []
if oom: adv.append('OOM-events gezien: RAM uitbreiden of VM-geheugen verhogen.')
if memav and pct(memav, 5) is not None and pct(memav, 5) < 512: adv.append('Beschikbaar RAM zakt (p5) onder 512 MB: RAM-uitbreiding aanbevolen.')
if sw and max(sw) > 512: adv.append('Swap > 512 MB gebruikt: geheugentekort.')
if psi > 5: adv.append('Geheugendruk (PSI avg10 p95 > 5): RAM-uitbreiding aanbevolen.')
if cpu95 > 80: adv.append('CPU p95 > 80%: meer cores/sterkere processor overwegen.')
print('\nIndicatief advies:', ' '.join(adv) if adv else 'geen knelpunt gezien in deze periode; ASUS behouden is verdedigbaar.')
