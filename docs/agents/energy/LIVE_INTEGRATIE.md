# Energy Agent — Live Integration (werkpakket A) — status 16-12-2026

Statuslabels: **IMPLEMENTED** (code gebouwd) · **TESTED** (lokale tests, aantallen hieronder) · **REVIEW_READY** · **BLOCKED** · **ACCEPTED_TESTDATA** (alleen de fixture 170aea1) · **PRODUCTION_GO** (alleen door Eelco; niet gegeven).

## 1. Inventarisatie (A1)
| Bron | Bevinding |
|---|---|
| Fixture `170aea1e7098f0fc07b91d15c9d04e634a6d2450` | **Niet op GitHub en niet in een lokale checkout** (`gh api …/commits/<sha>` = 422; `git fetch <sha>` = "not our ref"). De fixture is dus niet geïnspecteerd. **BLOCKED:** een Git-bundel of de pakketbron van Codex is nodig. Alles hieronder is gebouwd tegen de *vereisten* uit de opdracht en de bewezen eigenschappen (DynamicUser, localhost-API, POST geweigerd, herstel, persistente historie), niet tegen de fixturecode |
| Route `/api/energiehuis_energy_agent/advice` | Komt in geen enkele branch voor (grep). De agent biedt nu het **contract** op loopback; de Home Assistant-kant (brug/integratie) is niet gezien → **BLOCKED** op de fixture |
| Main `3e0be1e`, PR #117 (open, REVIEW_READY), #113, #99, #95, #94, #87, #86, #64, #24 | #117 = `fix/agents-herstel-2` (vóór mijn herstelrondes 4–7, onbeoordeeld). Mijn branches `claude/herstel-7` (a843f2d) → `claude/energy-advies-orchestrator` → `claude/energy-live-integratie` zijn nog niet onafhankelijk beoordeeld |
| RC3-leesproxy | Aanwezig in `claude/platform-rc3`; **hergebruikt** (samengevoegd, niet gekopieerd) en versterkt; geen tweede proxy gebouwd |
| Operational-readiness-kandidaten (Codex) | Niet gevonden op GitHub (zelfde oorzaak als de fixture) |

## 2. Wat is gebouwd (A2–A6)
| Onderdeel | Status | Bewijs |
|---|---|---|
| **A2 Leesproxy** (`platform/connectors/ha-read-proxy.cjs` + service-entrypoint `run-ha-read-proxy.cjs`): alleen proxy houdt het HA-token (bestand 0600/credential), expliciete entiteitenlijst per client (geen "alles"), alleen GET op `/api/states[/<id>]` en `/api/history/period`, **attribuutfiltering** (standaard alleen eenheid/klasse/naam/prijsverwachting), query ingeperkt, geen service-/config-/log-/camera-routes, 3xx van HA → 502 (nooit doorgeven of volgen), 8 MiB-grens, time-out 15 s, URL ≤ 2048, Bearer én `x-agent-token`, auditlog zonder geheimen, start niet zonder token/allowlist/loopback, upstream-http alleen op privéadres, TLS-validatie nergens uitgezet | IMPLEMENTED, **TESTED** | `tests/energy-live-proxy.test.cjs` 10/10 (nep-HA op loopback): onbekende entiteiten, POST/PUT/PATCH/DELETE/HEAD/OPTIONS, `..`/`%2e%2e`/`%2f`-padtrucs, querymanipulatie, redirect, te groot antwoord, onbevoegde clients (geen/fout/HA-token), tokenlekken, entrypoint-weigeringen; bestaande platformtests 33/33 |
| **A3 Energiehuis**: kaart haalt advies via **`hass.callApi('GET','energiehuis_energy_agent/advice')`** (HA-authenticatie; **geen** rechtstreekse browserverbinding met een agentpoort); Home-kaart, tab **AI Advies** (Advies · Historie met filters/uitleg · Status), onderbouwing + berekening, geldigheid, betrouwbaarheid, heartbeat, ontbrekende data, "geschat" vs "gerealiseerd"; bij een fout 5 min wachten (geen aanvraag per weergave) | IMPLEMENTED, **TESTED** | `tests/browser/ai-advies-ha-route.cjs` (390/768/1280 px + route ontbreekt), `ai-advies.cjs`, `agent-tab.cjs`; guard-test: `callApi` alleen als letterlijke `GET` |
| Agent-kant: `GET /api/energiehuis_energy_agent/advice` op loopback (alleen het weergavemodel; geen ruwe metingen/rechten), POST/PUT = 404, vreemde Host/Origin = 403, geen CORS | IMPLEMENTED, TESTED | `tests/energy-advies.test.cjs` |
| **A4 Financieel**: betrouwbaarheid **nooit hoog** bij onvolledige kosten of niet-volledig gemeten bronnen; zonder gaskosten: totaal *matig*, maanddoel *laag*, budget *matig* (ondergrens) met uitleg; prijscontrole (eenheden EUR/kWh, ct/kWh, EUR/MWh; ontbrekende eenheid = onzeker; onplausibel = ongeldig; negatieve prijzen geldig; tijdzone; kwartierraster; gaten; morgen na 15:00; zomer-/wintertijd; actualiteit) — **ongeldig = geen laadadvies**; financiële zelfcontrole (blokken, rendement, totaal) en bedragen in hele centen met verschil uit afgeronde bedragen | IMPLEMENTED, **TESTED** | `tests/energy-prijzen-cupra.test.cjs` 8/8, `energy-advies.test.cjs` 21 |
| **A5 Persoonlijk**: Cupra-behoefte uit SoC × accucapaciteit × streefniveau (alleen met ingestelde waarden en verse SoC; nooit een aangenomen capaciteit), 30/40 kWh als referentie, vertrektijd, vol laadvenster, waargenomen laadvermogen (6,7 kW is bovengrens, load balancing blijft leidend), geen aansturing | IMPLEMENTED, TESTED | idem |
| **A6 Pakket**: `energiehuis-energy-agent` en `energiehuis-ha-read-proxy` (.deb), ZIP, SHA256SUMS, Git-bundel | zie §5 | zie §5 |

**Nog niet gedaan (eerlijk):** maandprognose weigert al zonder `monthlyForecast` bij ontbrekende gegevens (`estimateCosts` → `insufficient_data`), maar prognose-versus-realisatie-vergelijking, Wh/kWh-tellers als bron en Daikin/Engie-specifieke adviezen zijn **niet** gebouwd. Vaste kosten staan in de bestaande berekening (`fixedMonthlyEur`), niet opnieuw getest. Entiteit-ID's en eenheden zijn kandidaten en moeten bij acceptatie worden bevestigd.

## 3. Architectuur (live)
```
Energiehuis-kaart (iPhone) ──HA-login──► Home Assistant ──[HA-brug: BLOCKED, fixture]──► Agent (127.0.0.1:8766) /api/energiehuis_energy_agent/advice
                                                                          │ GET met proxytoken (geen HA-token)
                                                       leesproxy (eigen identiteit, 127.0.0.1:8766→netwerk) ──GET, allowlist──► Home Assistant (VM 100)
```
VM 102 heeft nu **geen netwerk** (bewust). Voor live moet de agent de proxy bereiken en de proxy HA, **zonder** dat de agent HA bereikt: voorstel **aparte kleine LXC/VM "ha-proxy" (256 MB)** met firewall (HA:8123 alleen vanaf de proxy; agent alleen naar proxy:8766). Een Proxmox-wijziging → **BLOCKED tot akkoord**; niet uitgevoerd.

## 4. Upgrade vanaf de fixture (A6) — voorgesteld, niet uitgevoerd
Aannames (niet verifieerbaar zonder 170aea1): pakketnaam `energiehuis-energy-agent`, statemap `/var/lib/energiehuis-energy-agent`, poort 8765, config `/etc/energiehuis-energy-agent/fixture.json`. Controleer eerst met `dpkg -l | grep -i energ`, `systemctl cat <unit>`, `ls /var/lib/private`.
1. `node /usr/lib/…/state-inventory.cjs <state>` (voor) bewaren. 2. `energiehuis-energy-agent-backup fixture --stop`. 3. `sha256sum -c SHA256SUMS`, `dpkg-deb -c` controleren. 4. `apt install ./energiehuis-energy-agent_*.deb` (start niets). 5. `systemctl restart energiehuis-energy-agent` (fixture). 6. Inventory (na): historie **gelijk of hoger**. 7. Healthcheck `systemctl start energiehuis-energy-agent-health@8765`. 8. Rollback: oude .deb installeren + back-up terugzetten (tar), inventory vergelijken. Live-instantie blijft uit tot akkoord.

## 5. Pakket-eigenschappen
Mappen 0755, programmabestanden 0644 (uitgevoerde scripts 0755: alleen `/usr/sbin/*-backup` en maintainerscripts), root:root, state 0700 (`StateDirectoryMode=0700`), vertrouwelijke bestanden 0600 (credential-bestanden door de beheerder), `DynamicUser=yes`, `MemoryMax=192M`, `CPUQuota=50%`, `TasksMax=64`, `IPAddressDeny=any` + `IPAddressAllow=localhost`, geen auto-start, `postinst` start/enable niets, purge verwijdert de historie **niet**.

## 6. Zevendaags acceptatieplan (na akkoord en een ingerichte proxy; alleen lezen)
Dag 0: proxy + allowlist, entiteiten/eenheden bevestigen met `inspect` (alleen structuur, geen waarden in logs). Dag 1–2: simulatie, geen advies tonen; vergelijk metingen met het HA-dashboard. Dag 3–5: advies zichtbaar voor Eelco; elke dag `scripts/energy-agent-dagcontrole.cjs`; controleer: geen POST/schrijfverzoeken in proxylog, heartbeat < 5 min, geheugen < 100 MiB, historie groeit, kosten kloppen met Zonneplan/HomeWizard, prijscontrole `valid`. Dag 6: reboot- en SIGKILL-test. Dag 7: evaluatie (valse adviezen, betrouwbaarheid, laadplan versus werkelijke sessies). **NO-GO** bij elk schrijfverzoek aan HA, geheugen > `MemoryMax`, verkeerde bedragen, of ontbrekende historie.

## 7. Risico's, onbewezen aannames, beheerhandelingen
Risico's: fixture niet gezien (compatibiliteit onbewezen); proxy-HA-pad en firewall niet gebouwd; HA-brug onbekend; entiteiten/eenheden onbevestigd; `maxChargeKw` is bovengrens. Beheerhandelingen (Eelco): fixture-bundel/pakketbron aanleveren, proxy-host kiezen/goedkeuren, HA-token **zelf** in een 0600-bestand op de proxy-host (nooit in chat/repo), entiteitenlijst bevestigen, batterijcapaciteit/streefniveau invullen, productiegoedkeuring (PRODUCTION_GO) alleen door Eelco.

## 8. Testresultaten (lokaal, geen GitHub Actions)
- Node 22.23.5: `node --test tests/*.test.cjs platform/tests/*.test.cjs` → # tests 866 # pass 864 # fail 0 # skipped 2 
- Node **20.19.2** (zelfde versie als VM 102): Energy-suites (`tests/energy-*.test.cjs`, `remediation-energy`) → # tests 117 # pass 117 # fail 0 # skipped 0 ; de bredere run inclusief herstelrondes gaf 182 tests met **1 mislukking** in een Quality-Agent-test (QUALITY-02, testreporter gedraagt zich anders op Node 20; de Quality Agent maakt geen deel uit van dit pakket) — nog niet onderzocht/hersteld.
- Chromium-browsertests (exit 0): ai-advies, ai-advies-ha-route, agent-tab, agent-app-ingress, live-cockpit-home, regisseur-cockpit, mobile-visual, live-cockpit-immersive, charging-suggestions. WebKit niet gedraaid.
- Pakketcontrole (build uit exacte commit): alle bestanden root:root 0644, mappen 0755, alleen `/usr/sbin/energiehuis-energy-agent-backup` en maintainerscripts uitvoerbaar; `systemd-analyze security` blootstelling 1,3 "OK"; `systemd-analyze verify` alleen de verwachte melding dat `/usr/bin/node` in de bouwcontainer ontbreekt.
- Onbevoegde runtimeproef (containerproef, **geen VM-acceptatie**): uitgepakt pakket onder uid 65534 met Node 20.19.2 tegen een nep-HA op loopback: advies-route 200, POST 404, vreemde Host 403, healthcheck OK, statemap 0700, herstart na SIGKILL met behoud van historie (stale lock hersteld), geen root.

## 9. Aanvulling 17-12-2026
Maandbudgetbewaking (`view.budget`: status op koers/let op/overschreden/onvolledig; prognose alleen indicatief bij volledige kosten, anders ondergrens of geen) en **besparing zonder dubbeltelling** (`view.potentialSavings`: alleen het beste laadplan telt, nooit een som; "gerealiseerd" apart) zijn toegevoegd en getoond in de AI Advies-tab. Tests: Energy-suite 25/25; hele run 870 tests, 868 geslaagd, 0 mislukt, 2 overgeslagen. Eén tijdsafhankelijke test (vaste klok vs. echte klok in de adviesroute-test) is hersteld. Zie `BEHEER_MONITORING_ROLLBACK.md`.
