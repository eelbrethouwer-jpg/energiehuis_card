# Energy Agent — beheer, monitoring, herstel, back-up en rollback (17-12-2026)

Alleen adviserend: de agent kan geen Home Assistant-service aanroepen, de Alfen niet aansturen en raakt Active Load Balancing en de 1×40 A-grens niet aan (afgedwongen met tests: alleen `GET`, geen service-/WebSocket-schrijfcode). Geen echte tokens in repo of tests.

## 1. Gegevens en sensoren (kandidaten; bevestigen tijdens acceptatie)
| Behoefte | Configsleutel | Voorbeeld uit `config.example.json` | Opmerking |
|---|---|---|---|
| P1 (net) | `net` | `sensor.p1_meter_vermogen` | W of kW; verouderd = geen advies op basis hiervan |
| Zonnepanelen | `solar` | `sensor.goodwe_pv_power` | |
| Laadpaal (vermogen) | `charger` | `sensor.alfen_actief_vermogen_totaal` | alleen lezen |
| Zonneplan-prijs | `price` | `sensor.zonneplan_current_hourly_electricity_tariff` | eenheid/tijdvensters worden gevalideerd (`price-validation.cjs`) |
| Cupra-laadtoestand | `cupraSoc` | (leeg) | met `charging.batteryKwh` + `targetSoc` → persoonlijke laadbehoefte |
| Kosten | `electricityCostMonth`, `gasCostMonth` | | **zonder gaskosten is betrouwbaarheid maximaal "matig" en de prognose een ondergrens** |
Alle `entities` verlopen via de leesproxy (alleen deze ids in de allowlist; `node agent/…` genereert de lijst niet automatisch: de lijst in `proxy.json` is een bewuste, handmatige keuze).

## 2. Monitoring
- **Heartbeat/status:** `GET /status` en `/api/energiehuis_energy_agent/advice` (loopback); Energiehuis toont "Actief / Geen recente heartbeat / Fout / Niet verbonden" met tijdstip van de laatste analyse.
- **Healthcheck:** `energiehuis-energy-agent-health@<poort>.timer` (elke 5 min) → faalt bij heartbeat > 5 min of foutstatus; zichtbaar met `systemctl status` / `journalctl`.
- **Gegevenskwaliteit:** per bron actueel/verouderd/ontbreekt; per advies betrouwbaarheid hoog/matig/laag met redenen.

## 3. Automatisch herstel
`Restart=on-failure` (10 s, max. 5 starts per 10 min), `DynamicUser`, resource-limieten. Bewezen in een containerproef: herstart na `SIGKILL` met behoud van historie en herstel van een achtergebleven lock. **Nog niet bewezen op VM 102:** herstart na reboot en na stroomuitval met dit pakket (de fixture is wel zo bewezen [R]).

## 4. Back-up
`energiehuis-energy-agent-backup [fixture|live] [--stop]` (root): consistente tar van de 0700-statemap naar `/var/backups/energiehuis-energy-agent/` (0700) + SHA-256 + leesbaarheidscontrole. Wordt meegenomen in de dagelijkse app-back-up/`vzdump` van VM 102 (zie back-upplan). Back-ups bevatten historie, geen HA-token (dat staat alleen bij de proxy).

## 5. Rollback
1. `state-inventory.cjs` vóór en na een upgrade (aantallen besluiten/uren/dagen/maanden).
2. Terugdraaien: vorige `.deb` installeren (`apt install ./vorige.deb`), service herstarten; state blijft staan (niet in het pakket).
3. Bij beschadigde state: service stoppen, back-up terugzetten (`tar -xpf`), inventaris vergelijken, starten.
4. Live-instantie blijft standaard **uit**; uitzetten = `systemctl disable --now energiehuis-energy-agent-live`.

## 6. Wat nog moet vóór "live"
Fixture `170aea1` en de Home Assistant-brug zijn niet vindbaar (zie `LIVE_INTEGRATIE.md`); proxy-host + firewallpad; entiteiten/eenheden bevestigen; 7-daagse acceptatie; akkoord van Eelco.
