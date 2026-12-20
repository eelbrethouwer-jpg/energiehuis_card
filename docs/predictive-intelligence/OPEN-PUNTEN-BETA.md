# Open punten Energy Agent Beta (voor technische beoordeling en praktijkacceptatie)

## R2-reviewbevindingen
De opdracht vraagt om **alle vijf R2-reviewbevindingen** als open punten te behouden. De tekst van die vijf bevindingen is mij **niet aangeleverd** (alleen de A/B-herstelpunten uit de herstelopdracht staan in mijn context). Ik heb ze daarom niet verzonnen of herschreven. Plak de vijf in dit bestand (sectie hieronder) zodat ze één-op-één meegaan:

| # | Bevinding (letterlijk uit de review) | Status |
|---|---|---|
| R2-01 … R2-05 | *nog aan te leveren door de eigenaar* | OPEN |

## Bekende open punten uit mijn eigen zelfreview (herstelronde r2)
1. Het prijsmodel is een profielmediaan zonder marktbron; bandbreedte ongekalibreerd.
2. `definitionsProven` staat uit: voertuigdata levert geen laadenergie; de Beta gebruikt de handmatige waarde (`manual_needed_kwh`) en labelt dat zo.
3. Herbeoordeling na `WAIT_AND_RECHECK` gebeurt bij de volgende periodieke berekening (standaard elke 5 min) en bij het openen; er is geen aparte planner of melding.
4. Beslisrecords worden bewaard (max. 300) en achteraf beoordeeld op de prijshistorie van de bestaande History (kwartiermetingen van de *actuele* prijs, niet de bekende prijslijst). Gaten in die historie vertragen de beoordeling.
5. Kostenprognose, besparing en leren zijn schattingen; niets hiervan bewijst een besparing.
6. QUALITY-01 (agent/quality/isolation.cjs:79, `os.networkInterfaces()` ongeguard) is omgevingsgebonden en niet gewijzigd.
7. De installatieroute via `#branch` in de repository-URL is niet op een echte Home Assistant geprobeerd.
8. Jaarbudget: de seizoensverdeling is gelijkmatig tot er 12 kalendermaanden eigen historie (of een opgegeven profiel) zijn; de agent bewaart maandstanden maximaal 24 maanden en begint pas bij installatie, dus eerdere maanden moeten via `known_monthly_costs_json` worden aangevuld. De productie-app houdt het maanddoel van € 200 als maandgrens aan (ongewijzigd) tot de Beta is geaccepteerd.
9. Voorschotten worden niet uit Home Assistant gelezen maar door jou opgegeven; er is geen leveranciersintegratie.
