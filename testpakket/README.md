# Testpakket Energiehuis (energiehuis_card)

Status: **developer-tested** (lokaal geslaagd) / **ready for independent testing**. Niet independently tested.
Behandel dit pakket als onbetrouwbare uitvoerbare code tot het onafhankelijk is beoordeeld. Er is niets TestLab-specifieks: alleen een neutraal manifest (`manifest.json`) en een afhankelijkheidsvrije runner.

## Wat zit erin
- Hergebruik van alle bestaande Node-tests (`tests/*.test.cjs`, incl. de nachtwerk-tests) en de Chromium-suites onder `tests/browser/`; niets gedupliceerd.
- Nieuw, onafhankelijk berekend (`tests/pakket/*.test.cjs`, 41 tests): 
  - `slim-laden-orakel`: minimale laadkosten via een eigen dynamisch-programmeer-orakel (30 en 40 kWh, negatieve prijzen), chronologische vulling, handgolden (rendement, deeluur, zon-overschot), 1x40A-formule, hoge woningbelasting, ontbrekende P1, stale/onbereikbare laadpaal, onvoldoende uren, gewijzigde vertrektijd, failsafe bij onbetrouwbare data.
  - `batterij-orakel`: handgolden (zon-only, goedkoop laden/duur ontladen, negatieve prijs, onrendabele cyclus, slijtage), min/max SOC en vermogenslimieten, eigen replay van SOC en euro's over 60 seeds, geen dubbeltelling zon, geen toekomstige prijzen, dag/maand/jaar, capaciteitsvergelijking, ontbrekende data.
  - `algemeen-orakel`: energiebalans (500 seeds), huisverbruik excl. laadpaal/praktijk, kosten vast/dynamisch/salderen (handgolden), ontbrekende historie, unknown/unavailable, dagovergangen, zomer-/wintertijd (23/25 uur), contractopslag, behoud YAML-config (fixture uit main v1.40.0).
- `tests/browser/pakket-viewports.cjs`: 6 routes x iPhone 390x844, tablet-landscape 1280x800 en desktop 1440x900: geen JS-fouten, geen horizontaal scrollen, tikdoelen >= 44 px, herladen/gegevensbehoud, 0 servicecalls; screenshots in `testpakket/uitvoer/screenshots/`.
- Mutatiecontrole: de orakeltests zijn rood bevonden op bewust gebroken bundels (sorteervolgorde planner, slijtage weggelaten, kennishorizon opgeblazen, gat-verdeling terug). Via `EH_BUNDLE=<pad naar gemuteerde bundel>` kan dit herhaald worden.

## Draaien (vanuit de repo-root)
```
node testpakket/run.mjs --verify
node testpakket/run.mjs --list
node testpakket/run.mjs --profile smoke        # ~1 min
node testpakket/run.mjs --profile regression
node testpakket/run.mjs --profile full
```
Uitvoer: `testpakket/uitvoer/result-<profiel>.json` en `junit-<profiel>.xml`. Exitcodes: 0 ok, 1 mislukt, 2 onvolledig, 3 manifest/integriteit, 4 gebruik.
Browsertests gebruiken `EH_PLAYWRIGHT_MODULES` (in het manifest op `/opt/node22/lib/node_modules`); pas dat pad aan op de testmachine. Chromium is vereist; WebKit is NIET gebruikt.

## Verwachte resultaten
Alle tests geslaagd. Zie `RESULTATEN_LOKAAL.md` voor de lokaal echt gedraaide uitkomsten, duur en aantallen.

## Handmatige acceptatie
Zie `manual_checks` in het manifest: echte iPhone/Safari, echte Home Assistant, Alfen Active Load Balancing 1x40A.

## Beperkingen
Gesimuleerde HA-entiteiten; geen echte apparaten; geen WebKit; batterijorakels zijn goldens en replay, geen globale optimaliteitsproef.
