# Energy Agent — praktische acceptatietest op VM 102 (17-12-2026)

Doel: vaststellen dat de Energy Agent (RC3) op **VM 102 (agent-runtime, 1 GB, Node 20.19.2)** veilig, stabiel en betrouwbaar adviseert, zonder iets aan te sturen. Geen productiewijziging aan Home Assistant; alleen-lezen via de leesproxy. **Dit document is niet uitgevoerd op VM 102** (de VM is vanuit deze omgeving niet bereikbaar); de zelfproef is lokaal gedaan (zie §6).

## Voorwaarden (door Eelco)
1. Snapshot van VM 102 (Proxmox) vóór installatie.
2. Pakketten uit het opleverpakket (`energiehuis-energy-agent_0.3.0~rc3_all.deb`, `energiehuis-ha-read-proxy_0.3.0~rc3_all.deb`) + `SHA256SUMS` gecontroleerd (`sha256sum -c`).
3. Voor stap B (live): een **aparte** Home Assistant-gebruiker met een long-lived token voor de leesproxy (niet het beheerderstoken); entiteiten bevestigd (`LIVE_INTEGRATIE.md`). Het fixture-commit `170aea1…` is niet vindbaar: stap A draait daarom op het testprofiel.

## Stap A — fixture-instantie (testdata, ± 1 uur)
| # | Handeling | Verwacht |
|---|---|---|
| A1 | `apt install ./energiehuis-energy-agent_0.3.0~rc3_all.deb`; kopieer `fixture.json.example` → `/etc/energiehuis-energy-agent/fixture.json`; `systemctl enable --now energiehuis-energy-agent` | service actief, `NRestarts=0` |
| A2 | `systemctl enable --now energiehuis-energy-agent-health@8765.timer` | timer actief |
| A3 | `./acceptance-vm102.sh --instance fixture` | **0 FAIL** |
| A4 | `./acceptance-vm102.sh --instance fixture --restart-test` | herstart na `SIGKILL` binnen 20 s, state behouden |
| A5 | `energiehuis-energy-agent-backup fixture --stop`, daarna `node state-inventory.cjs` vóór/na terugzetten | aantallen gelijk |
| A6 | `apt install ./vorige.deb` (rollback) en weer `rc3` | state blijft, service start |
## Stap B — live via de leesproxy (7 dagen, pas na akkoord Eelco)
B1 proxy installeren + `proxy.json` met alleen de benodigde entiteiten; **firewall: alleen VM 102 → proxy**; B2 `live.json` invullen (`homeAssistantUrl` = proxy, `allowInsecureHosts` = proxy-IP, `costSensorMaxAgeMinutes` 360, `charging.socMaxAgeMinutes` 180, `batteryKwh`/`targetSoc` pas na bevestiging); B3 `systemctl start energiehuis-energy-agent-live` (niet enable); B4 dagelijks `acceptance-vm102.sh --instance live` en de handmatige controles hieronder.

## Handmatige controles (kan geen script)
- [ ] AI Advies-tab in Energiehuis toont "Actief" en een tijdstip van de laatste analyse; na `systemctl stop` binnen 3 minuten "Geen recente heartbeat".
- [ ] Per advies staan betrouwbaarheid en redenen; zonder gaskosten nooit "hoog" en een budget-ondergrens (geen definitief bedrag).
- [ ] Vergelijk 3 dagen lang het getoonde maandbedrag met het Zonneplan-dashboard (afwijking > 5% = melden).
- [ ] Laadplan: het voorgestelde schema is niet duurder dan "direct starten" op de getoonde prijzen; vergelijk met de werkelijke laadkosten van minimaal 3 sessies.
- [ ] Rond de maandwisseling (laatste en eerste dag): geen kosten van de vorige maand in de nieuwe maand; budget toont "onbekend/onvolledig" in plaats van een oud bedrag.
- [ ] De Alfen/Active Load Balancing en de 1×40 A-grens zijn ongewijzigd (de agent doet geen enkele schrijfactie; controleer in het HA-logboek dat de proxy-gebruiker alleen leest).
- [ ] Geheugen (`systemctl status`) < 128 MB; VM 102 houdt ≥ 300 MB vrij (`free -m`).

## Afbreekcriteria (direct `systemctl stop`, melden)
Advies zonder bruikbare brondata; bedrag dat afwijkt van de bron zonder uitleg; verkeerde maand bij maandwissel; service > 3 herstarts per uur; elke schrijfactie richting HA zichtbaar in het HA-logboek.

## 6. Wat lokaal al bewezen is (geen vervanging van stap A/B)
`acceptance-vm102.sh --selftest` op het uitgepakte rc3-pakket als gebruiker `nobody`, Node 20.19.2, nep-HA (lege sensorlijst) en nep-token: 14 PASS, 0 FAIL, 1 SKIP (systemd). Systemd-, journal-, healthcheck- en beveiligingscontroles zijn dus **nog niet** op een echte VM gedraaid.

## 7. Review RC2 → RC3 (bevindingen en correcties)
| Ernst | Bevinding (RC2) | Correctie (RC3, getest in `tests/energy-rc3-adversarial.test.cjs`) |
|---|---|---|
| HOOG | Kosten-/gassensoren deelden het 30-minutenvenster met vermogens; sensoren die alleen bij verandering rapporteren werden "verouderd" → budget vaak "onbekend". | `costSensorMaxAgeMinutes` (standaard 360, 1–2880); vermogens/prijs blijven op 30 min. |
| HOOG | Maandwissel: een maandwaarde van 23:50 gold om 00:10 nog als "gemeten" (oude maand in de nieuwe). | Periodecontrole (dag/maand/jaar) op de **Nederlandse kalender**: een teller uit een vorige periode is `stale` (`previous_period`). DST-dag (25 uur) getest. |
| MIDDEL | Cupra-SoC viel na 30 min weg → persoonlijke laadbehoefte vrijwel nooit actief. | `charging.socMaxAgeMinutes` (standaard 180). |
| MIDDEL | Een ondergrens die het maandbudget al haalde stond als "onvolledig" i.p.v. "overschreden". | Status `overschreden` heeft voorrang (ondergrens ≥ budget is zeker overschreden). |
| — | Vaste kosten, negatieve kosten (teruglevering), `unknown/NaN/''`, toekomstige tijdstempel, bestaande configs met groot `sensorMaxAgeMinutes`, dubbeltelling besparingen | Getest zonder bevinding (11 nieuwe tests; RC2-suite 210/210 groen op Node 22 en 20). |
**Niet beoordeeld/aanwezig:** echte HA-data, fixture `170aea1…`, echte Zonneplan-tarieven; financiële uitkomsten blijven simulaties.
