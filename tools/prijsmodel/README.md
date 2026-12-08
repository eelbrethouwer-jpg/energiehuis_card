# Prijsmodel (v1, in ontwikkeling)

Schat 1 tot 4 dagen vooruit of stroom **duurder of goedkoper** wordt dan het recente gemiddelde, verder dan wat Zonneplan zelf afgeeft. Het geeft een **niveau**, geen exact bedrag: gasprijs en storingen zijn niet te voorspellen.

**Status:** alleen rekenen en terugtesten. Eenheidstests draaien op nepdata; de terugtest is daarnaast op 6 december 2026 gedraaid op echte openbare data (zie hieronder). Niet gekoppeld aan Home Assistant en niet in de kaart opgenomen. De kaart (`energiehuis-card.js`) is ongewijzigd.

## Terugtest op echte data (6 december 2026, lokaal gedraaid, niet in CI)
Data: groothandels-day-ahead-prijzen NL (Energy-Charts) en gemeten weer (Open-Meteo, een algemeen punt in midden-Nederland), 703 dagen van 2025-01-01 t/m 2026-12-05; 2026-11-21 ontbreekt bij de bron. Het zijn **geen** Zonneplan-consumentenprijzen; voor het niveau ten opzichte van het recente gemiddelde maakt dat weinig uit, maar de bedragen zijn marktprijzen.

Gemiddelde absolute fout op de relatieve dagprijs (lager is beter):

| Horizon | Model | Recent gemiddelde | Zelfde dag vorige week | Weerregel van de kaart |
|---|---|---|---|---|
| 1 dag | 16,4% | 23,0% | 28,5% | 21,6% |
| 2 dagen | 17,4% | 23,6% | 28,6% | 22,2% |
| 3 dagen | 17,9% | 24,1% | 28,7% | 22,6% |
| 4 dagen | 18,4% | 24,4% | 28,8% | 23,0% |

Bij ongeveer 70% van de signalen (duurder/goedkoper) kiest het model de goede kant en 5 tot 6% de verkeerde kant; de weerregel haalt 54 tot 57% goed en 13% verkeerde kant. De uitkomst is stabiel over 2025 en 2026.

**Lees dit voorzichtig:**
- Het is een **bovengrens**: het model krijgt het werkelijke weer van die dag. Echte weersvoorspellingen zijn minder nauwkeurig, vooral op dag 3 en 4. Daarom loopt de fout hierboven alleen op door het oudere vergelijkingsgemiddelde.
- Een variant met alleen kalenderkenmerken (weekend, seizoen) haalt 21,2% (1 dag) en 23,5% (4 dagen): ongeveer de helft van de winst ten opzichte van het recente gemiddelde komt uit weekend en seizoen, de rest uit het weer.
- Een eerlijke test met gearchiveerde weersvoorspellingen (bijvoorbeeld de Previous Runs API van Open-Meteo) is nog niet gedaan.

## Werking
- Per dag: doel = dagprijs ten opzichte van het gemiddelde van de 14 dagen die op het voorspelmoment bekend waren.
- Kenmerken: wind, bewolking, temperatuur, zaterdag/zondag, seizoen. Ridge-regressie, geen externe pakketten.
- De terugtest (`walkForward`) traint per dag alleen met wat toen bekend was (getest: geen vooruitkijken) en vergelijkt met drie alternatieven: het recente gemiddelde, dezelfde dag vorige week en de bestaande weerindicatie van de kaart. Het CLI meldt expliciet als het model die niet verslaat.
- **Bovengrens:** de terugtest gebruikt gemeten weer. Echte weersvoorspellingen zijn minder nauwkeurig, zeker op dag 3 en 4. Gebruik later gearchiveerde voorspellingen voor een eerlijk oordeel.

## Gebruik
```sh
node tools/prijsmodel/fetch-data.cjs dagen.json 2025-01-01   # haalt openbare prijs- en weerdata op (internet nodig, geen sleutel)
node tools/prijsmodel/cli.cjs backtest dagen.json 3
node tools/prijsmodel/cli.cjs predict dagen.json weer.json sensor.json
```
`dagen.json`: `[{ "day": "2026-11-01", "avg": 0.21, "wind": 6.2, "cloud": 70, "temp": 8.5 }]` (€/kWh, wind in m/s). `weer.json`: dezelfde velden zonder `avg` voor de komende dagen.

De uitvoer is een sensorbeschrijving (`forecast` in €/kWh, per uur, met een vlak daggemiddelde per dag) die de kaart al leest via `prijsvoorspelling: sensor.naam`. Zelf een sensor vullen (bijvoorbeeld via een REST-sensor of script in Home Assistant) is een volgende stap.

## Nog open
- Terugtest met gearchiveerde weersvoorspellingen in plaats van gemeten weer.
- Dagelijks ophalen van de weersvoorspelling (Open-Meteo forecast) en de prijsdata, en het model laten draaien op de ASUS of in Home Assistant.
- Vergelijken met wat Zonneplan zelf voorspelt.
- Koppeling met Home Assistant en weergave van de onzekerheid in de kaart.
