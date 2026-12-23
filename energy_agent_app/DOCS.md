# Energiehuis Energy Agent (experimenteel)

Draait zelfstandig naast Home Assistant, ook als er geen dashboard open is. De app **leest alleen** (toestanden en recorderhistorie) en bedient niets.

## Installeren
1. Voeg deze repository toe als app-repository in Home Assistant en installeer *Energiehuis Energy Agent*.
2. Maak bij voorkeur een aparte Home Assistant-gebruiker zonder beheerdersrechten, maak daarvoor een langdurig toegangstoken en vul het in bij `ha_token`. Let op: zo'n token is **niet** technisch alleen-lezen; de app zelf doet uitsluitend leesverzoeken.
3. Controleer `entities_json` en vul alleen entiteiten in die echt bestaan. Start de app en open **Energy Agent** in de zijbalk (alleen beheerders).

## Opties
| Optie | Betekenis |
| --- | --- |
| `monthly_target_eur` | Jouw maanddoel voor energie (standaard € 200; een eigen ingestelde waarde blijft staan). |
| `fixed_monthly_eur` | Vaste kosten per maand die niet in de kostensensoren zitten. |
| `fixed_costs_included` | Aan als de kostensensoren de vaste kosten al bevatten; dan worden ze niet nog eens opgeteld. |
| `charging_max_kw` | Maximaal laadvermogen. Leeg = geen laadplanning; de agent raadt dit niet. |
| `departure_time` | Vertrektijd (HH:MM, Nederlandse tijd) waarvoor 30 en 40 kWh worden gepland. |
| `export_value_eur_kwh` | Waarde van teruggeleverde stroom. Leeg = zonnestroom telt niet mee in de planning. |
| `history_backfill_days` | Eenmalig inlezen van recorderhistorie (0 = uit, standaard 10). |
| `approvals_ui` | Knoppen Goedkeuren/Afwijzen/Later. Standaard uit. Een beoordeling wordt alleen vastgelegd. |

Nuttige extra entiteiten in `entities_json`: `practice` (vermogen praktijkruimte), `gasCostMonth` (zonder gaskosten is de prognose een ondergrens).

## Goed om te weten
- Prijzen die langer dan twee uur niet zijn bijgewerkt geven `uncertain_prices` en geen laadplan. Gaten in de prijsreeks worden getoond.
- De prognose gaat over de lopende maand, niet over een jaar of termijnbedrag, en kent geen seizoenscorrectie.
- Dagwaarden die vóór versie 0.2.1 zijn opgeslagen kunnen te hoog zijn (dalingen werden genegeerd); ze worden niet herschreven en verdwijnen na 90 dagen.

## Gegevens
In `/data`: `agent-state.json` (status, voorstellen, beoordelingen), `agent-state.history.json` (uurhistorie, 90 dagen) en `agent-state.audit.jsonl` (auditlog). Ze verlaten je systeem niet. Er is geen externe AI-verbinding.

## Terugdraaien
Stop de app of installeer de vorige versie; de HACS-kaart en je automatiseringen zijn niet gewijzigd. Versie 0.1.0 negeert de nieuwe bestanden en velden.

## Maandprognose en Cupra-advies in Energiehuis

De optionele kaartstatus bevat de prognose en actuele laadscenario's. De
prognose gebruikt de gemeten maandstand en historische dagkosten. Zonder
voldoende historie, gaskosten of bekende vaste kosten blijft de uitkomst
onvolledig. Er wordt geen weers- of seizoenscorrectie toegepast.

- Voeg in `entities_json` desgewenst `gasCostMonth` toe met de bestaande
  maandelijkse gaskostensensor in euro's. Gebruik een kostensensor, geen
  gasvolume. Controleer of de sensor actueel is.
- Stel `fixed_monthly_eur` in voor aanvullende vaste maandkosten. Gebruik
  `fixed_costs_included: true` uitsluitend als de kostensensoren die kosten
  al bevatten. Een expliciete nul betekent dat er geen extra kosten zijn.
- Voor laadscenario's stel je `charging_max_kw` in op het werkelijk
  beschikbare maximale laadvermogen. Zonder deze instelling wordt niet
  gerekend. De vertrektijd is `departure_time`.
- `export_value_eur_kwh` is de waarde van teruglevering. Zonder waarde
  wordt zonnestroom niet meegerekend. Met waarde gebruikt de planning
  historisch gebruikelijk overschot, geen weersvoorspelling.

De 30 en 40 kWh scenario's zijn alternatieven. Mogelijke besparingen zijn
simulaties. Een verschil achteraf blijft een schatting. De agent bedient
geen laadpaal of andere apparaten. Herstart de app na wijzigingen.

**Voorspeld tegenover gemeten:** na elke vertrektijd vergelijkt de agent de vooraf voorspelde besparing met de gemeten uitkomst. De referentie is dezelfde kWh direct laden vanaf het moment van het advies, tegen de gemeten kwartierprijzen. Het referentievermogen is het hoogste laadvermogen dat tussen advies en vertrek in een kwartier is gemeten; dat wordt constant gehouden. Het is dus niet het ingestelde maximum, en één korte piek maakt de referentie sneller klaar.

Een sessie telt alleen mee als aan alles is voldaan; de rest staat er met reden bij:
- Minstens 80% van de geladen kWh viel binnen de geadviseerde laadblokken, gerekend naar de werkelijke overlap in tijd.
- Van elk kwartier tussen advies en vertrek is het laadvermogen gemeten en is een eigen kwartierprijs bekend. Een uurgemiddelde uit de statistieken, een onaannemelijke prijs of een oude waarde die uit de Home Assistant-geschiedenis is doorgetrokken telt niet.
- Het plan rekende met hooguit 5% zonnestroom en de geladen hoeveelheid wijkt hooguit 25% af van het plan.

Ontbreekt een deel van de vermogensmetingen, dan volgt er geen bedrag. Of het plan is gevolgd wordt dan nog wel getoond, zolang minstens 80% van de kwartieren is gemeten. Laadvermogen tot 100 W telt als stilstand.

Pas vanaf 5 sessies volgt een conclusie. De referentie is berekend en niet gemeten, dus het blijft een onderbouwde schatting. Laadplannen van vóór deze functie tellen niet mee.
