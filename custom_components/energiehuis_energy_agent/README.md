# Lokale kaartkoppeling
Installeer deze map als `custom_components/energiehuis_energy_agent` in de
Home Assistant-configuratiemap en herstart Home Assistant. Voeg daarna via
Instellingen → Apparaten en diensten → Integratie toevoegen de integratie
Energiehuis Energy Agent toe.

Werk de Energy Agent-app bij naar 0.3.0 en zet `publish_card_snapshot` aan.
Deze optie schrijft een beperkte momentopname naar
`/share/energiehuis_energy_agent/status.json`. De app krijgt hiervoor
schrijftoegang tot de gedeelde map. De integratie leest uitsluitend het
vaste bestand. De kaart gebruikt de HA-sensor
`sensor.energiehuis_energy_agent` via de ingelogde HA-sessie. Bij een
hernoemde sensor kan de kaartoptie `agent_entity` worden ingesteld.

De momentopname is zichtbaar voor lokale apps met toegang tot /share en via
de HA-sensor voor gebruikers met leesrechten. Er worden geen tokens
geëxporteerd. De recorder bewaart het snapshot-attribuut niet. Deze
voorlopige koppeling is nog niet op een echte HA-host gevalideerd.

Terugdraaien kan door de optie uit te zetten en de integratie te verwijderen.
Verwijder desgewenst daarna het lokale status.json-bestand.

## Jaarvergelijking van de Beta (optioneel)
Zet in de Energy Agent Beta (vanaf 0.5.0-beta.8) de optie `publish_year_snapshot`
aan. De Beta schrijft dan een klein overzicht naar
`/share/energiehuis_energy_agent/beta-jaarvergelijking.json` (alleen
percentages en uren, geen tokens en geen ruwe metingen). De integratie (0.2.0)
toont dat als `sensor.energiehuis_energy_agent_jaarvergelijking`; het attribuut
`line` bevat de korte regel. Zonder bestand is de sensor niet beschikbaar.
Terugdraaien: optie uitzetten en het bestand verwijderen.

## Adviezen van de Beta (optioneel)
Zet in de Energy Agent Beta (vanaf 0.5.0-beta.14) de optie
`publish_advice_snapshot` aan. Nodig: integratie 0.3.0. De Beta
schrijft dan haar geldige adviezen naar
`/share/energiehuis_energy_agent/beta-adviezen.json`. De integratie toont ze
als `sensor.energiehuis_energy_agent_adviezen`: de stand is het aantal
adviezen, het attribuut `advice` bevat de teksten en `practice` de stand van
de vergelijking met de buitentemperatuur. Verlopen adviezen vallen weg; is het
bestand ouder dan twee uur, dan is de sensor niet beschikbaar.
Terugdraaien: optie uitzetten en het bestand verwijderen.

## Vloerverwarming van de Beta (optioneel)
Zet in de Energy Agent Beta (vanaf 0.5.0-beta.20) de optie
`publish_floor_snapshot` aan. Nodig: integratie 0.5.0. De Beta schrijft
dan tien waarden naar
`/share/energiehuis_energy_agent/beta-vloerverwarming.json`. Alle sensoren
beginnen met `sensor.energiehuis_energy_agent_`:

| Sensor | Eenheid |
| --- | --- |
| `badkamervloer_vandaag`, `_gisteren`, `_gemiddeld`, `_maand` | kWh |
| `badkamervloer_kosten_vandaag`, `_gisteren`, `_gemiddeld`, `_maand` | EUR |
| `praktijk_verwarming_vandaag` | kWh |
| `praktijk_warm_verwarmd_24u` | uur |

`status` is `ok`, `leert_nog` of `geen_gegevens`. Bij te weinig gegevens is de
stand onbekend, nooit 0. Is het bestand ouder dan twee uur of van gisteren, dan
zijn de sensoren niet beschikbaar. De waarden zijn schattingen en een deel van
een bestaand totaal (attribuut `waarvan`); tel ze daar niet bij op. Ze hebben
daarom geen `state_class`.
Terugdraaien: optie uitzetten en het bestand verwijderen.

## Cv-ketel van de Beta (optioneel)
Zet in de Energy Agent Beta (vanaf 0.5.0-beta.22) de optie
`publish_boiler_snapshot` aan. Nodig: integratie 0.6.0. De Beta schrijft
dan vijf waarden naar
`/share/energiehuis_energy_agent/beta-cv-ketel.json`. Alle sensoren
beginnen met `sensor.energiehuis_energy_agent_`:

| Sensor | Stand | Attributen |
| --- | --- | --- |
| `cv_gas_vandaag`, `cv_gas_gisteren` | m³ | `verwarming`, `warm_water`, `onduidelijk`, `dekking_procent` |
| `cv_gas_gemiddeld` | m³ per dag | `verwarming`, `warm_water`, `onduidelijk`, `gemeten_dagen` |
| `douches_vandaag`, `douches_gisteren` | aantal | `mogelijk` |

Elke sensor heeft ook `status`, `label` (schatting) en `bijgewerkt`:
- `ok`: de waarde en de verdeling zijn bekend.
- `leert_nog`: de verdeling, het gemiddelde of `mogelijk` is nog onbekend. Het
  dagtotaal of het aantal douches kan al wel bekend zijn.
- `geen_gegevens`: er is te weinig gemeten.

Ontbrekende gegevens zijn onbekend, nooit 0. Bij minder dan 90% gasmetingen is
het gas onbekend; bij minder dan 90% van gas en warmtevraag samen zijn de
douches onbekend. Is het bestand ouder dan twee uur of van gisteren, dan zijn de
sensoren niet beschikbaar. Douchetijden staan niet in het bestand. De sensoren
hebben geen `state_class`, want het gas zit al in de gewone gasmeter.
Terugdraaien: optie uitzetten en het bestand verwijderen.

## Sluipverbruik van de Beta (optioneel)
Zet in de Energy Agent Beta (vanaf 0.5.0-beta.24) de optie
`publish_standby_snapshot` aan. Nodig: integratie 0.7.0. De Beta schrijft
de uitkomst naar
`/share/energiehuis_energy_agent/beta-sluipverbruik.json`.

Sensor: `sensor.energiehuis_energy_agent_sluipverbruik`, in W. De stand is het
huidige laagste huisverbruik in de nacht.

| Attribuut | Betekenis |
| --- | --- |
| `status` | `leert_nog`, `geen_gegevens`, `normaal` of `gestegen` |
| `eerder` | wat voor dezelfde nachten en tijden eerder normaal was, in W |
| `nachten`, `nachten_eerder` | bruikbare nachten in de laatste week en in de vier weken ervoor |
| `praktijk` | `afgetrokken`, `niet_afgetrokken` of `onbekend` |
| `weken` | hooguit 8 weken met `van`, `tot`, `nachten` en `watt` |
| `label`, `bijgewerkt` | schatting; moment van de analyse |

- `geen_gegevens`: minder dan drie bruikbare nachten in de laatste week. De
  stand is dan onbekend, nooit 0.
- `leert_nog`: de stand is bekend, maar er zijn te weinig vergelijkbare eerdere
  nachten. `eerder` is dan onbekend.

Is het bestand ouder dan twee uur of beschadigd, dan is de sensor niet
beschikbaar. Er is geen `state_class`, want het is een schatting. `weken` wordt
niet in de recorder bewaard. Terugdraaien: optie uitzetten en het bestand
verwijderen.

## Prijsverwachting van de Beta (optioneel)
Zet in de Energy Agent Beta (vanaf 0.5.0-beta.17) de optie
`publish_price_snapshot` aan. Nodig: integratie 0.4.0. De Beta schrijft
dan de verwachte uurprijzen naar
`/share/energiehuis_energy_agent/beta-prijsverwachting.json`. De integratie
toont ze als `sensor.energiehuis_energy_agent_prijsverwachting`: de stand is
het aantal verwachte uren, `hours` bevat de prijs met bandbreedte in euro per
kWh en `accuracy` de gemeten fout van de laatste dagen. Is het bestand ouder
dan twee uur, dan is de sensor niet beschikbaar.
Terugdraaien: optie uitzetten en het bestand verwijderen.
