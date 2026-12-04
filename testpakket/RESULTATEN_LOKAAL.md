# Lokale resultaten testpakket Energiehuis
Status: developer-tested (lokaal gedraaid door Claude). Niet independently tested. Alle cijfers komen uit `testpakket/uitvoer/result-<profiel>.json` (echt gedraaid op 4 dec 2026, ca. 05:45-05:55 UTC, Linux, Node 22, Chromium; WebKit NIET UITGEVOERD).

## Profiel smoke
Totaal: {'passed': 3, 'failed': 0, 'not_run': 0, 'manual': 0}  
Duur: 1.0 s (streef 5 min); exitcode runner: 0

| test | status | duur (s) | geslaagd/mislukt/overgeslagen | max RSS KB (niet gemeten: /usr/bin/time ontbreekt) |
|---|---|---|---|---|
| static-build | geslaagd | 0.1 | - | None |
| orakel-utc | geslaagd | 0.3 | 41/0/0 | None |
| browser-laaduitleg | geslaagd | 0.7 | - | None |

## Profiel regression
Totaal: {'passed': 11, 'failed': 0, 'not_run': 0, 'manual': 0}  
Duur: 22.0 s (streef 20 min); exitcode runner: 0

| test | status | duur (s) | geslaagd/mislukt/overgeslagen | max RSS KB (niet gemeten: /usr/bin/time ontbreekt) |
|---|---|---|---|---|
| static-build | geslaagd | 0.1 | - | None |
| unit-bestaand-utc | geslaagd | 3.2 | 600/0/0 | None |
| unit-bestaand-ams | geslaagd | 3.6 | 600/0/0 | None |
| orakel-utc | geslaagd | 0.3 | 41/0/0 | None |
| orakel-ams | geslaagd | 0.3 | 41/0/0 | None |
| browser-viewports | geslaagd | 6.3 | - | None |
| browser-laaduitleg | geslaagd | 0.7 | - | None |
| browser-batterij-causaal | geslaagd | 0.9 | - | None |
| browser-meterinconsistentie | geslaagd | 0.6 | - | None |
| browser-laadsuggesties | geslaagd | 1.7 | - | None |
| browser-stroomvergelijker | geslaagd | 4.4 | - | None |

## Profiel full
Totaal: {'passed': 16, 'failed': 1, 'not_run': 0, 'manual': 0}  
Duur: 157.3 s (streef 40 min); exitcode runner: 1

| test | status | duur (s) | geslaagd/mislukt/overgeslagen | max RSS KB (niet gemeten: /usr/bin/time ontbreekt) |
|---|---|---|---|---|
| static-build | geslaagd | 0.1 | - | None |
| unit-bestaand-utc | geslaagd | 3.3 | 600/0/0 | None |
| unit-bestaand-ams | geslaagd | 4.0 | 600/0/0 | None |
| orakel-utc | geslaagd | 0.5 | 41/0/0 | None |
| orakel-ams | geslaagd | 0.4 | 41/0/0 | None |
| browser-viewports | geslaagd | 6.5 | - | None |
| browser-laaduitleg | geslaagd | 0.7 | - | None |
| browser-batterij-causaal | geslaagd | 1.0 | - | None |
| browser-meterinconsistentie | geslaagd | 0.7 | - | None |
| browser-laadsuggesties | geslaagd | 1.9 | - | None |
| browser-batterij-financien | geslaagd | 4.6 | - | None |
| browser-batterij-persoonlijk | geslaagd | 2.6 | - | None |
| browser-stroomvergelijker | geslaagd | 4.5 | - | None |
| browser-mobiel-visueel | geslaagd | 4.1 | - | None |
| browser-regisseur | geslaagd | 0.9 | - | None |
| browser-cockpit-home | geslaagd | 20.1 | - | None |
| browser-cockpit-immersive | mislukt | 101.4 | - | None |

## Bekende afwijking in het full-profiel (bestaande test, niet door dit pakket veroorzaakt)
`browser-cockpit-immersive` (tests/browser/live-cockpit-immersive.cjs, bestaande suite) gaf 43/51 met 8 FAIL-regels ("definitieve Home ... - pv dagregels", alle 8 viewports). 
- Dezelfde suite faalt identiek op een ongewijzigde checkout van origin/main (d15be8b) op hetzelfde moment (05:49 UTC): dit is dus geen regressie van het nachtwerk.
- Dezelfde suite gaf 51/51 op de integratiebranch rond 23:10 UTC de avond ervoor. De suite gebruikt de werkelijke klok (bijv. `Date.now()` en middernacht-berekening voor de dagtellers) en is dus tijdstip-afhankelijk; de oorzaak is niet verder onderzocht en de suite is niet aangepast (geen assertions verzwakt).
- Gevolg: het full-profiel geeft op dit tijdstip exitcode 1. Aanbeveling: onafhankelijk herdraaien op een ander tijdstip van de dag en de suite van de eigenaar deterministisch laten maken (vaste klok).

## Mutatiecontrole (orakels rood op bewust gebroken bundels)
Via `EH_BUNDLE=<gemuteerde bundel> node --test tests/pakket/*.test.cjs`: sorteervolgorde van de planner omgekeerd => 3 tests rood; slijtage weggelaten => 2 rood; kennishorizon opgeblazen (look-ahead) => 1 rood; gat-verdeling in sum-reeks teruggezet => 1 rood. (Gemuteerde bundels staan niet in de repo.)

## Niet uitgevoerd
WebKit/Safari/echte iPhone; echte Home Assistant, Alfen, GoodWe; CI (GitHub Actions bewust niet gebruikt).
