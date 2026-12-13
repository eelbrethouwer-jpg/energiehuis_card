# Energiehuis Energy Agent (experimenteel)

Draait zelfstandig naast Home Assistant, ook als er geen dashboard open is. De app **leest alleen** (toestanden en recorderhistorie) en bedient niets.

## Installeren
1. Voeg deze repository toe als app-repository in Home Assistant en installeer *Energiehuis Energy Agent*.
2. Maak een langdurig toegangstoken voor een account dat alleen de benodigde gegevens ziet en vul het in bij `ha_token`.
3. Controleer `entities_json` en vul alleen entiteiten in die echt bestaan. Start de app en open **Energy Agent** in de zijbalk (alleen beheerders).

## Opties
| Optie | Betekenis |
| --- | --- |
| `monthly_target_eur` | Jouw maanddoel voor energie. |
| `charging_max_kw` | Maximaal laadvermogen. Leeg = geen laadplanning; de agent raadt dit niet. |
| `departure_time` | Vertrektijd (HH:MM, Nederlandse tijd) waarvoor 30 en 40 kWh worden gepland. |
| `export_value_eur_kwh` | Waarde van teruggeleverde stroom. Leeg = zonnestroom telt niet mee in de planning. |
| `history_backfill_days` | Eenmalig inlezen van recorderhistorie (0 = uit, standaard 10). |
| `approvals_ui` | Knoppen Goedkeuren/Afwijzen/Later. Standaard uit. Een beoordeling wordt alleen vastgelegd. |

Nuttige extra entiteiten in `entities_json`: `practice` (vermogen praktijkruimte), `gasCostMonth` (zonder gaskosten is de prognose een ondergrens).

## Gegevens
In `/data`: `agent-state.json` (status, voorstellen, beoordelingen), `agent-state.history.json` (uurhistorie, 90 dagen) en `agent-state.audit.jsonl` (auditlog). Ze verlaten je systeem niet. Er is geen externe AI-verbinding.

## Terugdraaien
Stop de app of installeer de vorige versie; de HACS-kaart en je automatiseringen zijn niet gewijzigd. Versie 0.1.0 negeert de nieuwe bestanden en velden.
