# Energiehuis Energy Agent BETA

Afzonderlijke Home Assistant-app naast de bestaande *Energiehuis Energy Agent*. **Alleen lezen**: ze gebruikt de bestaande leesclient (uitsluitend `GET /api/states` en recorderhistorie), haalt met `weather_forecast` een openbare weersverwachting op, bedient niets, roept geen services aan en wijzigt geen automatiseringen.

| | Productie-app | Beta-app |
|---|---|---|
| Slug | `energy_agent` | `energy_agent_beta` |
| Zijbalk | Energy Agent | Energy Agent Beta |
| Poort (Ingress) | 8099 | 8100 |
| Data | `/data` van de productie-app | `/data` van de beta-app (`beta-*.json`) |
| Versie | 0.4.0 | 0.5.0-beta.27, eigen updatekanaal (`#beta-apps`) |
| `/share`-koppeling | optioneel kaartstatus | geen |

De Beta toont: bevestigde tegenover verwachte uurprijzen (verwacht = gestreepte balk met bandbreedte), het laadadvies met reden, laatste veilige laadstart en herbeoordelingsmoment, voertuiggegevens met kwaliteit per tijdlaag, de kostenprognose naast eerdere maandstanden, besparing (schatting) en wat het systeem leert (beoordeelde adviezen, backtest). Zie `DOCS.md`.
