# Vloerverwarming: temperatuur tegenover stroomverbruik

Gebouwd in Energy Agent Beta 0.5.0-beta.19. Alleen lezen: de Beta bedient geen thermostaten.

## 1. Vier template-helpers (voorstel, nog niet aangemaakt)

Home Assistant bewaart geen langetermijnstatistieken van climate-entiteiten. Deze sensoren lossen dat op. De statistiek begint pas na het aanmaken.

```yaml
template:
  - sensor:
      - name: "Badkamer vloer temperatuur"
        unique_id: badkamer_vloer_temperatuur
        device_class: temperature
        state_class: measurement
        unit_of_measurement: "°C"
        state: "{{ state_attr('climate.badkamer_vloerverwarming', 'current_temperature') }}"
        availability: "{{ state_attr('climate.badkamer_vloerverwarming', 'current_temperature') is number }}"
      - name: "Badkamer vloer insteltemperatuur"
        unique_id: badkamer_vloer_insteltemperatuur
        device_class: temperature
        state_class: measurement
        unit_of_measurement: "°C"
        state: "{{ state_attr('climate.badkamer_vloerverwarming', 'temperature') }}"
        availability: "{{ state_attr('climate.badkamer_vloerverwarming', 'temperature') is number }}"
      - name: "Praktijk vloer temperatuur"
        unique_id: praktijk_vloer_temperatuur
        device_class: temperature
        state_class: measurement
        unit_of_measurement: "°C"
        state: "{{ state_attr('climate.praktijk_vloerverwarming', 'current_temperature') }}"
        availability: "{{ state_attr('climate.praktijk_vloerverwarming', 'current_temperature') is number }}"
      - name: "Praktijk vloer insteltemperatuur"
        unique_id: praktijk_vloer_insteltemperatuur
        device_class: temperature
        state_class: measurement
        unit_of_measurement: "°C"
        state: "{{ state_attr('climate.praktijk_vloerverwarming', 'temperature') }}"
        availability: "{{ state_attr('climate.praktijk_vloerverwarming', 'temperature') is number }}"
```

Hetzelfde kan via Instellingen → Apparaten & diensten → Helpers → Template → Sensor, met dezelfde namen. De beschikbaarheid toetst alleen het attribuut, omdat de toestand van de badkamerthermostaat altijd `unknown` is. De Beta zoekt precies deze entity-id's: `sensor.badkamer_vloer_temperatuur`, `sensor.badkamer_vloer_insteltemperatuur`, `sensor.praktijk_vloer_temperatuur`, `sensor.praktijk_vloer_insteltemperatuur`. Terugdraaien: de sensoren verwijderen.

## 2. Berekening

- Bron: 5-minutenstatistieken, eens per uur gelezen. Eenheden worden gecontroleerd (W of kW, °C).
- Restvermogen = net (afname positief) + zon − laadpaal − praktijk. Ontbreekt één meting, dan is het restvermogen onbekend. Alleen een zonmeting die ontbreekt terwijl de zon onder is, telt als 0.
- **Schone cyclus:** temperatuurstijging met een duidelijke vermogenspuls rond het laagste punt. **Verstoord:** wel een sprong, maar vermengd met andere apparaten; telt met de mediaan van schone cycli. **Niet te beoordelen:** de stroommeting ontbreekt; verhoogt alleen de bovengrens. Een stijging zonder sprong is geen cyclus.
- Vermogen, minuten en kWh per cyclus worden uit de metingen geleerd (minstens vijf schone cycli). Er staat geen vaste waarde in de code.
- **Bandbreedte** (ongeveer 90%): de onzekerheid van het basisniveau rond elke schone cyclus, de volle spreiding (p10 tot p90) voor elke verstoorde cyclus, en de gemeten spreiding per keer over alle cycli van die dag samen.
- Dagtotalen worden vervangen, nooit opgeteld. Een herstart telt dus niets dubbel. Een bewaarde dag wordt niet vervangen door een dag met minder metingen.
- Praktijk: verwarmingsblokken alleen apart bij aantoonbare samenhang met een stijgende temperatuur; anders "praktijk totaal".

Grenzen: een ander apparaat met vergelijkbaar vermogen dat precies tegelijk met een temperatuurstijging aangaat, is niet te onderscheiden. Een dag met wisselende instelling telt niet mee in de vergelijking.

### Controle met echte gegevens, ook zonder helpers

`scripts/floor-heating-check.cjs` rekent met dezelfde module, maar haalt de temperaturen uit de geschiedenis die Home Assistant van de thermostaten bewaart. Alleen lezen, schrijft niets weg, toont alleen dagtotalen:

```bash
HA_URL=http://homeassistant.local:8123 HA_TOKEN="$HA_TOKEN" node scripts/floor-heating-check.cjs
```

## 3. Adviezen

| Advies | Kanaal | Voorwaarde |
| --- | --- | --- |
| Verbruik en kosten per dag | `bathroom` | geleerd en minstens één volledige dag |
| Meer of minder dan normaal | `bathroom` | minstens 7 dagen met dezelfde instelling (± 0,3 °C) en buitentemperatuur (± 2,5 °C); verschil minstens 25% en 0,4 kWh |
| Effect van een andere instelling | `bathroom` | minstens 14 dagen, twee instellingen met elk 5 dagen, en een aantoonbaar verschil |
| Praktijk verwarmt terwijl het al warm is | `practice` | 2 uur of langer in 24 uur, minstens 2 °C boven de instelling |

Geen enkel advies noemt een oorzaak.

## 4. Weergave in Home Assistant (voorstel, niet gebouwd)

De adviezen lopen al mee in `sensor.energiehuis_energy_agent_adviezen` als `publish_advice_snapshot` aanstaat. Dat bestand bevat geen losse cijfers per dag. Voor een regel bij de tegel Badkamer (dashboard energie-nieuw, tab Huis) is dus een extra sensor nodig:

1. Beta: optie `publish_floor_snapshot` (standaard uit) die `/share/energiehuis_energy_agent/beta-vloerverwarming.json` schrijft.
2. Integratie 0.5.0: `sensor.energiehuis_energy_agent_vloerverwarming`, stand = kWh van gisteren, attributen vandaag, gemiddelde, bandbreedte, kosten, status en tijdstip. Geen `state_class`, want het is een schatting die nog kan worden bijgewerkt.
3. Dashboard: tegel Badkamer in de optie "zones" aan die sensor koppelen. Tab Huis toont alleen adviezen met kanaal `gas`, `gasM3`, `practice` of `practiceImportKwh`; badkameradviezen staan daar pas als `/local/energie-dashboard-card.js` ook `bathroom` toelaat. Die kaart staat niet in deze repository.
