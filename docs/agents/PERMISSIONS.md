# Bevoegdheden

Niveau 3: zelfstandig analyseren en acties voorbereiden ter goedkeuring. Niveau 4: zelfstandig handelen binnen technisch afgedwongen grenzen. Geen agent breidt zijn eigen bevoegdheden uit.

| Agent | Niveau |
| --- | --- |
| Energy, Engineering, Construction, Family, Orchestrator | 3 |
| Product, Quality, Pitmaster, Innovation | 4 |

## Energy Agent nu

| Actie | Status | Afdwinging |
| --- | --- | --- |
| HA-toestanden en historie lezen | zelfstandig | alleen GET in `HomeAssistantReader` |
| Eigen geheugen, voorstellen, audit | zelfstandig | tool registry |
| Beoordelen via browser | **uit** tot `approvals_ui: true` | eigen header + JSON, Ingress-gateway of loopback |
| Apparaten bedienen, HA schrijven | niet gebouwd | `physical`/`external_write` geblokkeerd |
| Betaalde AI, data naar buiten | niet gebouwd | `paid`/`data_export` geblokkeerd, geen netwerkcode |

## Hercontrole herstelronde (13-12-2026, eigen controle)

Niveaus ongewijzigd; `core/policy.cjs` is niet aangepast. Er is geen agent die eigen rechten, beleid of productiecode kan wijzigen.

| Punt | Bevinding |
| --- | --- |
| Tool registry | `external_write`, `physical`, `paid`, `data_export` geblokkeerd; `charger.control` geweigerd. |
| Buiten de registry | Opslag, audit en statusserver schrijven alleen eigen bestanden. Pitmaster (andere repository) gebruikt de registry niet; alleen-lezen door een vaste lijst WebSocket-commando's. |
| Subprocessen | Alleen Quality (testcommando's, git, container) en de app-starter. Zonder bewezen isolatie draait niets onbeheerd. `tests.run` is effect `code_execution` (alleen Quality) met toestemming die op de uitvoeringsgrens wordt gecontroleerd; de isolatie zelf is niet bewezen. |
| Netwerk | HA: GET, geen redirects, HTTP alleen naar een adres dat bij het verbinden in het eigen netwerk ligt. Product: GET, doorverwijzingen alleen binnen api.github.com. Quality-container: geen netwerk. Pitmaster: lezen via WebSocket. |
| Bestanden | Eigen uitvoermappen; Quality in een wegwerpmap. Op de host (handmatig) is er geen bestandsafscherming. |
| Goedkeuren | Voert niets uit; browser vraagt de getoonde versie; standaard uit. |
| Configuratie | Komt van de eigenaar, nooit uit de geteste of gelezen repository. |
| Onvertrouwde tekst | Gemarkeerd en opgeschoond; verleent geen bevoegdheid. Geen AI-provider actief (`none`/`mock`). |
| Fail-closed | Isolatie, prijzen, eenheden, testtotalen, zichtbaarheid. |

## Ontwikkelagents (Claude Code, Codex, ChatGPT)

Zelfstandig: analyse, ontwikkeling, refactoring, lokale tests, bugfixes, documentatie, roadmap, simulaties, niet-kritieke merges en stabiele niet-kritieke releases (zie `AGENTS.md` §9).

Toestemming van de eigenaar vereist: fysieke aansturing; HA-schrijfrechten; wijzigen van productieautomatiseringen; betaalde AI-API's; externe uitwisseling van persoonsgegevens; destructieve migraties; wijzigingen aan authenticatie/beveiliging; nieuwe externe toegang; kritieke releases; actieve wijzigingen aan HomeHub; onomkeerbare handelingen.
