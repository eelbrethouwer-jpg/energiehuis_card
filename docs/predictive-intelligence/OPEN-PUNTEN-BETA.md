# Open punten Energy Agent Beta 0.5.0-beta.3

Gegenereerd uit `agent/beta/findings.cjs` met `node scripts/export-findings.cjs`; niet met de hand wijzigen. Machineleesbaar: `bevindingen-beta-3.json` (schema `aio-findings/1`). **De agent sluit nooit een bevinding af**: de praktijkstatus blijft `open` tot Eelco die zelf wijzigt.

## Oorspronkelijke R2-reviewbevindingen (behouden, individueel herkenbaar)

De tekst van R2-01 t/m R2-05 is **niet aanwezig** in de repository, in de reviewoverdracht (`OVERDRACHT-HERSTEL-R2-20261219.md` beschrijft de A/B-herstelpunten, niet deze vijf) of in de opdrachten. Ze zijn niet verzonnen. Lever de originele tekst aan; hij wordt dan ongewijzigd in `agent/beta/findings.cjs` opgenomen.

| ID | Prioriteit | Technisch | Praktijk | Blokkade |
|---|---|---|---|---|
| R2-01 | onbekend | niet_te_beoordelen | open | Brontekst van de bevinding niet aangeleverd. |
| R2-02 | onbekend | niet_te_beoordelen | open | Brontekst van de bevinding niet aangeleverd. |
| R2-03 | onbekend | niet_te_beoordelen | open | Brontekst van de bevinding niet aangeleverd. |
| R2-04 | onbekend | niet_te_beoordelen | open | Brontekst van de bevinding niet aangeleverd. |
| R2-05 | onbekend | niet_te_beoordelen | open | Brontekst van de bevinding niet aangeleverd. |

## Praktijkbevindingen en voortgang (beta.2 en beta.3)

### PB-01 · Zonneplan-prijzen: "sensor actueel maar geen bekende prijzen"

- **Prioriteit:** hoog
- **Omschrijving:** De prijssensor werd als actueel herkend, maar er kwamen geen bekende prijzen uit. Oorzaak in de code: de agent las de prijslijst niet zoals de kaart (geen omrekening van 1e-7 euro, ontbrekende veldnamen). Hersteld met een parser die de kaartregels volgt en bij elk probleem een uitleg geeft.
- **Testinstructie voor Eelco:** Open Beheer → Gegevensbronnen → Prijsdiagnose en kijk of "Bekende toekomstige prijzen" > 0 is en of de vermelde eerste prijs gelijk is aan de Zonneplan-app. Open Slim laden en vergelijk de balken.
- **Verwachte uitkomst:** Bevestigde prijzen verschijnen en komen overeen met de Zonneplan-app; bij een afwijkende sensorstructuur staat er in Beheer een concrete reden.
- **Technische teststatus:** lokaal getest (synthetische Zonneplan-structuur, 1e-7 schaal, tijdzones); echte sensor nog niet gezien
- **Praktijkacceptatie:** open
- **Bewijs:** tests/beta3-prices-sessions.test.cjs
- **Blokkade:** Echte attributen van de sensor zijn niet beschikbaar buiten jouw Home Assistant; de prijsdiagnose toont ze.

### PB-02 · Laadplanning 30 en 40 kWh

- **Prioriteit:** hoog
- **Omschrijving:** De sessies zijn los van de voertuigdata en hebben nu drie uitkomsten: haalbaar, onhaalbaar (aantoonbaar te weinig tijd of vermogen) of niet te beoordelen (ontbrekende prijzen, vermogen of vertrektijd), telkens met reden.
- **Testinstructie voor Eelco:** Open Slim laden. Kijk bij 30 en 40 kWh naar de status en de reden. Controleer de kosten en het laadvenster tegen de kwartierprijzen.
- **Verwachte uitkomst:** Haalbare sessies tonen kosten en tijdvak; een sessie wordt alleen "onhaalbaar" genoemd als tijd of vermogen ontbreekt; ontbrekende gegevens geven "niet te beoordelen" met reden.
- **Technische teststatus:** lokaal getest
- **Praktijkacceptatie:** open
- **Bewijs:** tests/beta3-prices-sessions.test.cjs, tests/predictive-charging.test.cjs
- **Blokkade:** —

### PB-03 · Cupra Born en Alfen automatisch koppelen

- **Prioriteit:** hoog
- **Omschrijving:** Voertuigsensoren worden herkend op de standaard-id's van de kaart en op naam, eenheid en apparaatklasse; onduidelijke kandidaten blijven ongekoppeld. Handmatige koppeling (vehicle_entities_json) gaat voor.
- **Testinstructie voor Eelco:** Open Beheer → Sensorconfiguratie. Controleer per rol of de gekoppelde sensor klopt, en of ontbrekende rollen (capaciteit, beschikbare energie, tijdstempels, vertrektimers) bestaan onder een andere naam.
- **Verwachte uitkomst:** Elke gekoppelde sensor is de juiste; ontbrekende rollen zijn zichtbaar en handmatig te koppelen.
- **Technische teststatus:** lokaal getest (herkenning op synthetische id's)
- **Praktijkacceptatie:** open
- **Bewijs:** tests/beta3-discovery-import.test.cjs
- **Blokkade:** De werkelijke entiteitsnamen van de nieuwe Cupra-sensoren zijn niet in de repository bekend.

### PB-04 · Voertuigmeetdefinities bewijzen

- **Prioriteit:** hoog
- **Omschrijving:** Capaciteit, beschikbare energie en SoC sluiten niet aantoonbaar op elkaar aan; de Beta gebruikt de handmatige laadenergie en toont de berekening uit de auto alleen als indicatie.
- **Testinstructie voor Eelco:** Vergelijk in Slim laden de indicatieve laadbehoefte uit de auto met de werkelijke geladen energie van minstens 3 volledige sessies.
- **Verwachte uitkomst:** Overeenkomst binnen enkele procenten over meerdere sessies; pas dan definitions_proven aanzetten.
- **Technische teststatus:** lokaal getest (indicatie, niet gebruikt)
- **Praktijkacceptatie:** open
- **Bewijs:** tests/beta3-prices-sessions.test.cjs
- **Blokkade:** —

### PB-05 · Historie importeren uit langetermijnstatistieken

- **Prioriteit:** middel
- **Omschrijving:** Prijzen (uurgemiddelde) en maandkosten worden idempotent uit de statistieken van Home Assistant gelezen (alleen lezen). Maanden van een ander contract tellen niet mee; cumulatieve sensoren worden niet geïmporteerd.
- **Testinstructie voor Eelco:** Open Beheer → Datahistorie en kijk welke sensoren statistieken hebben, hoeveel uren en maanden zijn overgenomen en wat is overgeslagen (met reden). Herstart de app: de aantallen mogen niet verdubbelen.
- **Verwachte uitkomst:** Overgenomen maanden en uren kloppen met de HA-statistieken; na herstart blijven de aantallen gelijk.
- **Technische teststatus:** lokaal getest (nep-WebSocket, idempotentie); echte statistieken niet gezien
- **Praktijkacceptatie:** open
- **Bewijs:** tests/beta3-discovery-import.test.cjs
- **Blokkade:** Echte statistiek-ids en de aard van de maandsensoren (resetten ze elke maand?) zijn onbekend.

### PB-06 · Jaarbudget en seizoensverdeling

- **Prioriteit:** hoog
- **Omschrijving:** € 2.400 per jaar is een gemiddelde. Voorlopig seizoensprofiel (instelbaar) dat per maand wordt bijgesteld met eigen volledige maanden; maandbudgetten vormen exact het jaarbudget; voorschotten, kosten en afwijking zijn gescheiden; geen groene status zonder complete gegevens.
- **Testinstructie voor Eelco:** Open Prognose en Overzicht. Vul advance_monthly_eur en zo nodig known_monthly_costs_json en seasonal_profile_json in. Controleer maandbudgetten, afwijking en de status.
- **Verwachte uitkomst:** Status is grijs of oranje zolang gegevens ontbreken; groen alleen met complete gegevens; de som van de maandbudgetten is het jaarbudget.
- **Technische teststatus:** lokaal getest
- **Praktijkacceptatie:** open
- **Bewijs:** tests/seasonal-budget.test.cjs
- **Blokkade:** Het voorlopige profiel is een algemene aanname; de kwaliteit blijkt pas na maanden eigen data.

### PB-07 · Prijsintelligentie: wind- en zonverwachting

- **Prioriteit:** hoog
- **Omschrijving:** De Beta haalt een openbare wind- en zonverwachting op (Open-Meteo, uit te zetten met weather_forecast) en leert uit de eigen prijshistorie hoeveel die de prijs verlaagt. Dagelijks worden drie methoden nagerekend; weer telt alleen mee als de fout aantoonbaar daalt.
- **Testinstructie voor Eelco:** Open Prognose en kijk bij "Verwachte wind en zon". Open daarna Leren en kijk welke methode nu wordt gebruikt en wat de gemiddelde fout per methode is.
- **Verwachte uitkomst:** Wind en zon staan per dag in beeld; na minstens 10 meetdagen staat er of weer wordt gebruikt en waarom.
- **Technische teststatus:** lokaal getest (synthetisch weer en openbare marktprijzen); echte sensor niet gezien
- **Praktijkacceptatie:** open
- **Bewijs:** tests/price-weather-learning.test.cjs
- **Blokkade:** —

### PB-08 · Voorspelkwaliteit en leren

- **Prioriteit:** middel
- **Omschrijving:** Voorspellingen worden vastgelegd op het beslismoment en achteraf vergeleken met werkelijke uurprijzen; de ontwikkeling van de kwaliteit staat in Leren zonder claim van besparing.
- **Testinstructie voor Eelco:** Kijk na 3 tot 7 dagen in Leren: aantal beoordeelde adviezen, gemiddelde afwijking en bias.
- **Verwachte uitkomst:** Een eerlijk beeld, ook als het model niet beter is dan de baseline.
- **Technische teststatus:** lokaal getest
- **Praktijkacceptatie:** open
- **Bewijs:** tests/predictive-charging.test.cjs, tests/price-forecast-herstel.test.cjs
- **Blokkade:** —

### PB-09 · Dashboard met vijf tabbladen en onderste navigatie

- **Prioriteit:** middel
- **Omschrijving:** Overzicht, Slim laden, Prognose, Leren en Beheer; compact, donker, mobile-first met Nederlandse labels en uitklapbare details.
- **Testinstructie voor Eelco:** Open de app op de iPhone en loop alle vijf tabbladen door; let op leesbaarheid, tikdoelen en de onderste balk.
- **Verwachte uitkomst:** Alles leesbaar en bruikbaar zonder horizontaal scrollen.
- **Technische teststatus:** lokaal getest in Chromium (390, 768, 1280 px); iPhone niet getest
- **Praktijkacceptatie:** open
- **Bewijs:** docs/predictive-intelligence/beta3-screenshots
- **Blokkade:** Safari op iPhone en de Home Assistant-app zijn niet getest.

### PB-10 · Upgrade van beta.2 naar beta.3

- **Prioriteit:** hoog
- **Omschrijving:** Bestaande Beta-gegevens (beslisrecords, historie, opties) blijven behouden; nieuwe opties zijn optioneel.
- **Testinstructie voor Eelco:** Werk de app bij in Home Assistant; controleer dat vastgelegde adviezen en historie er nog zijn en dat de app start.
- **Verwachte uitkomst:** App start na update zonder opnieuw configureren; eerdere adviezen zichtbaar.
- **Technische teststatus:** lokaal getest (statebestand en opties van beta.2 tegen het nieuwe schema)
- **Praktijkacceptatie:** open
- **Bewijs:** tests/beta3-discovery-import.test.cjs
- **Blokkade:** Echte update via de Supervisor niet uitgeprobeerd.

### PB-11 · Docker-build en echte installatie

- **Prioriteit:** middel
- **Omschrijving:** De image is niet in deze omgeving gebouwd; de Supervisor-validatie van config.yaml is wel gedaan met de echte Supervisor-code.
- **Testinstructie voor Eelco:** Installeer/werk bij via het betakanaal en kijk in het Supervisor-log of de build en start slagen.
- **Verwachte uitkomst:** App bouwt en start; paneel "Energy Agent Beta" opent.
- **Technische teststatus:** deels getest (Supervisor-validatie)
- **Praktijkacceptatie:** open
- **Bewijs:** scripts/validate-apps-with-supervisor.py
- **Blokkade:** Docker-daemon niet beschikbaar tijdens de bouw.

