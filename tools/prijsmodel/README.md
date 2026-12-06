# Prijsmodel (v1, in ontwikkeling)

Schat 1 tot 4 dagen vooruit of stroom **duurder of goedkoper** wordt dan het recente gemiddelde, verder dan wat Zonneplan zelf afgeeft. Het geeft een **niveau**, geen exact bedrag: gasprijs en storingen zijn niet te voorspellen.

**Status:** alleen rekenen en terugtesten, getest met **nepdata (gesimuleerd)**. Het is niet getest met echte prijzen, niet gekoppeld aan Home Assistant en niet in de kaart opgenomen. De kaart (`energiehuis-card.js`) is ongewijzigd.

## Werking
- Per dag: doel = dagprijs ten opzichte van het gemiddelde van de 14 dagen die op het voorspelmoment bekend waren.
- Kenmerken: wind, bewolking, temperatuur, zaterdag/zondag, seizoen. Ridge-regressie, geen externe pakketten.
- De terugtest (`walkForward`) traint per dag alleen met wat toen bekend was (getest: geen vooruitkijken) en vergelijkt met drie alternatieven: het recente gemiddelde, dezelfde dag vorige week en de bestaande weerindicatie van de kaart. Het CLI meldt expliciet als het model die niet verslaat.
- **Bovengrens:** de terugtest gebruikt gemeten weer. Echte weersvoorspellingen zijn minder nauwkeurig, zeker op dag 3 en 4. Gebruik later gearchiveerde voorspellingen voor een eerlijk oordeel.

## Gebruik
```sh
node tools/prijsmodel/cli.cjs backtest dagen.json 3
node tools/prijsmodel/cli.cjs predict dagen.json weer.json sensor.json
```
`dagen.json`: `[{ "day": "2026-11-01", "avg": 0.21, "wind": 6.2, "cloud": 70, "temp": 8.5 }]` (€/kWh, wind in m/s). `weer.json`: dezelfde velden zonder `avg` voor de komende dagen.

De uitvoer is een sensorbeschrijving (`forecast` in €/kWh, per uur, met een vlak daggemiddelde per dag) die de kaart al leest via `prijsvoorspelling: sensor.naam`. Zelf een sensor vullen (bijvoorbeeld via een REST-sensor of script in Home Assistant) is een volgende stap.

## Nog open
- Gegevens ophalen: prijshistorie (Zonneplan-sensor of openbare dagprijzen) en weerhistorie. Dat vraagt netwerktoegang en mogelijk een sleutel; niet in deze PR.
- Terugtest op echte data en vergelijken met wat Zonneplan zelf voorspelt.
- Koppeling met Home Assistant en weergave van de onzekerheid in de kaart.
