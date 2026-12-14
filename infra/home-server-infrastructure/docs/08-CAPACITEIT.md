# 10. Capaciteitsmeetplan (≥ 14 dagen)

Meting: `11-capacity-monitoring.sh --uitvoeren` (systemd-timer, CSV per minuut/5 min) in VM's + op host via `pvesh` (Proxmox-eigen cijfers, geen extra diensten). Rapport: `capacity-report.py`.

Meten: CPU gemiddeld/piek, load, RAM per VM, swap, OOM-meldingen (`journalctl -k | grep -i oom`), SSD-vulling + I/O-busy, netwerk, VM-beschikbaarheid, temperatuur (`sensors`, indien beschikbaar), stroomverbruik (slimme meter-stekker, optioneel), build-/testtijden (`time`), agentbelasting, gelijktijdige Claude+Codex, HA-stabiliteit.
Representatieve belasting: bestaande projecten Energiehuis, Douglas Designer, BBQ Planner, Family Planner, Energy Agent (alleen read-only/test), HomeHub alleen voorbereiden. Geen conflict met Codex/TestLab; geen GitHub Actions.

## Hardwarebesluit na 14 dagen
| Waarneming | Advies |
|---|---|
| Piek-RAM host > 85 % of swap/OOM | Alleen RAM erbij (naar 16 GB) |
| CPU-piek > 80 % langer dan builds nodig hebben | Nieuwe CPU/machine 16 GB |
| Dev-builds/Playwright traag + agents | 32 GB + 4–8 kernen |
| Alles < 70 % | ASUS houden |
| SSD > 70 % of hoge I/O-wacht | Grotere/betere SSD (≥ 500 GB NVMe/SATA) |
Dit is **voorlopig**: pas na echte data besluiten.
