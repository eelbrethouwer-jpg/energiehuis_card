# Energiehuis v1.42.0 — prijsmodel: prijsniveau 1 tot 4 dagen vooruit

## Nieuw

- **Prijsmodel v1** (`tools/prijsmodel/`): schat 1 tot 4 dagen vooruit of stroom **duurder of goedkoper** wordt dan het gemiddelde van de afgelopen 14 dagen, verder vooruit dan Zonneplan zelf prijzen afgeeft. Het geeft een niveau, geen exact bedrag.
  - Rekent met wind, bewolking, temperatuur, weekend en seizoen (ridge-regressie, geen externe pakketten).
  - `cli.cjs backtest` en `cli.cjs predict`; `fetch-data.cjs` haalt openbare prijs- (Energy-Charts) en weerdata (Open-Meteo) op, zonder sleutel.
  - De uitvoer heeft het sensorformaat dat de kaart al leest via `prijsvoorspelling: sensor.naam`.

## Terugtest (6 december 2026, lokaal, 703 dagen echte marktdata)

Gemiddelde fout op het relatieve dagniveau: model 16,4% (1 dag) tot 18,4% (4 dagen), tegen 23,0% tot 24,4% voor het recente gemiddelde en 21,6% tot 23,0% voor de huidige weerregel van de kaart. Dit is een **bovengrens**: het model kreeg het gemeten weer, niet de weersvoorspelling. Details in `tools/prijsmodel/README.md`.

## Wat er niet verandert

- **De kaart zelf is functioneel ongewijzigd**; alleen het versielabel gaat naar v1.42.0. Het model is nog niet aan Home Assistant gekoppeld en draait niet automatisch.
- Geen nieuwe configuratie, servicecalls, opslagkeys of wijzigingen aan Alfen, loadbalancing of 1×40 A.

**Praktisch getest:** nee. Eenheidstests op nepdata; de terugtest op echte data is lokaal gedraaid, niet in CI.
