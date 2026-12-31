# Cv-ketel: warmtevraag tegenover gas

Gebouwd in Energy Agent Beta 0.5.0-beta.21. Alleen lezen: de Beta bedient geen thermostaat of ketel.

## Bronnen

| Gegeven | Bron | Hoe gelezen |
| --- | --- | --- |
| Warmtevraag aan/uit | `binary_sensor.ketel_verwarmt_woonkamer` | GET `/api/history/period`, via de lezer die de app al had, één dag per aanvraag |
| Gas | `sensor.gas_meter_gas` | 5-minutenstatistiek, via de bestaande websocket-opdrachten |

Een binary_sensor heeft geen langetermijnstatistieken. Zijn geschiedenis gaat zo ver terug als Home Assistant bewaart, standaard ongeveer tien dagen; daarom bewaart de Beta dagtotalen. De lijst met toegestane websocket-opdrachten is niet uitgebreid. De dagtellers `sensor.ketel_keer_aan_vandaag` en `sensor.ketel_uren_aan_vandaag` worden niet gebruikt: zij kunnen een korte uitval als nieuwe start tellen.

## Verdeling van het gas (schatting)

- **Waarschijnlijk warm water:** gas zonder warmtevraag.
- **Verwarming:** gas tijdens warmtevraag en tot 5 minuten erna, want de gasmeter loopt achter.
- **Onduidelijk:** tijdens warmtevraag minstens 2,2 keer het gewone tempo, plus aansluitende stappen vanaf 1,5 keer. Ook gas op momenten waarop de warmtevraag of de gasmeting ontbreekt.

De drie delen zijn samen altijd het dagtotaal. Het gewone tempo is de mediaan van alle beurten van de laatste 30 dagen (minstens vijf); er staat geen vaste waarde in de code. Tot die tijd staat er "leert nog".

Grenzen: een koude start met hoog vermogen kan als onduidelijk tellen. Warm water met een laag gasverbruik tijdens warmtevraag telt als verwarming.

## Beurten

Een onderbreking tot drie minuten is geen nieuwe start, want de thermostaat valt soms ongeveer een minuut weg. Een langere uitval is onbekend. Een dag met minder dan 90% metingen telt niet mee in gemiddelden, advies en weervergelijking. Een beurt over middernacht telt als start op de eerste dag; de tijd wordt over beide dagen verdeeld.

## Douches (schatting)

Er is geen watermeter in de berekening. Een douche is een aaneengesloten blok gas zonder warmtevraag van minstens 0,12 m³ (ruim 30 liter), met minstens één stap van 0,06 m³ in 5 minuten. Kleinere blokken heten kort warm water.

- **Liters:** 1 m³ gas verwarmt ongeveer 270 liter van 10 naar 38 °C bij 90% rendement. Dit is een aanname.
- **Duur:** het aantal liters gedeeld door 8 tot 12 liter per minuut, begrensd door de 5-minutenstappen waarin gas doorging.
- **Tijdens verwarmen:** veel gas tijdens warmtevraag telt hooguit als "mogelijk". Een blok dat doorloopt in de warmtevraag telt één keer.

Grenzen: twee douches met minder dan ongeveer 10 minuten ertussen tellen als één. Een bad of lange afwas kan op een douche lijken. Douchetijden blijven 45 dagen bewaard onder `/data`; daarna alleen het aantal per dag. Ze gaan niet naar `/share`; met `publish_boiler_snapshot` (0.5.0-beta.22, standaard uit) alleen aantallen en gas per dag, zie `custom_components/energiehuis_energy_agent/README.md`.

Met een gekoppelde watermeter kan de Beta later echte liters gebruiken in plaats van deze aannames.

## Advies bij pendelen

Grens per dag: minstens zes beurten korter dan tien minuten, en minstens de helft van alle beurten. Advies vanaf drie van zulke dagen in de laatste zeven.

- **Tien minuten:** een beurt die korter duurt, bestaat voor een groot deel uit starten en opwarmen.
- **Zes per dag en de helft:** een paar korte beurten zijn gewoon, bijvoorbeeld als de kamer bijna op temperatuur is.
- **Drie dagen:** één zachte of afwijkende dag is geen patroon.

Deze grenzen zijn een praktische keuze, geen norm. Beurten zonder gasverbruik tellen niet als korte beurt. Het advies vraagt om de aanvoertemperatuur en het ketelvermogen te controleren, noemt geen oorzaak als feit en geen besparing.

## Buitentemperatuur

Het verwarmingsgas gaat per volledige dag door het bestaande model (`usage-weather.cjs`, minstens 21 dagen). Dagen met meer dan 20% onduidelijk gas (en meer dan 0,1 m³) tellen niet mee. Zodra dit kanaal te beoordelen is, vervangt het in de adviezen het oordeel over al het gas.

## Controle met echte gegevens

```bash
HA_URL=http://homeassistant.local:8123 HA_TOKEN="$HA_TOKEN" node scripts/boiler-check.cjs
```
