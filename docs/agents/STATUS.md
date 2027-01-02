# Status agentprogramma — 13 december 2026

## Energy Agent Beta · 2 januari 2027 · release 0.5.0-beta.27 voorbereid

Beste startmoment voor wasmachine en vaatwasser (#188). Alleen lezen, niets wordt geschakeld. Praktisch niet getest; nog niet gepubliceerd.

## Energy Agent Beta · 1 januari 2027 · release 0.5.0-beta.26 voorbereid

Start ook bij een beschadigd bestand met laadadviezen (#186). Op hetzelfde kanaal volgt Infrastructure Agent 0.1.0-beta.2 (#160). Praktisch niet getest; nog niet gepubliceerd.

## HACS-kaart · 1 januari 2027 · release 1.48.0 voorbereid

Zonnepanelencheck (#163) en weekpieken (#155, #179). Alleen lezen. Praktisch niet getest; nog niet gepubliceerd. App en integratie ongewijzigd.

## Energy Agent Beta · 31 december 2026 · cv-ketel (0.5.0-beta.21 gepubliceerd, sensoren in concept 0.5.0-beta.22)

Warmtevraag tegenover gas. Alleen lezen, geen bediening en geen nieuwe websocket-opdrachten. Automatisch getest met verzonnen reeksen; praktisch niet getest. Zie [CV-KETEL.md](../predictive-intelligence/CV-KETEL.md).

## Energy Agent Beta · 30 december 2026 · vloerverwarming (0.5.0-beta.19 gepubliceerd, sensoren gepubliceerd in 0.5.0-beta.20)

Temperatuur tegenover stroomverbruik voor badkamer en praktijk. Alleen lezen, geen bediening. Automatisch getest met verzonnen reeksen; praktisch niet getest. Vier template-helpers in Home Assistant ontbreken nog. Zie [VLOERVERWARMING.md](../predictive-intelligence/VLOERVERWARMING.md).

## Energy Agent · 19 december 2026 · release 1.47.0 voorbereid

PR #121 gemerged op `75b8b1b15b19a360bff5f7382038b9cd910ea540`.
App 0.4.0 en kaart 1.47.0. Opt-in kaartstatus zonder token. Geen apparaatbediening.
Gerichte tests 7/7. UTC 703/706 en Amsterdam 705/706 geslaagd.
QUALITY-01 faalt door geblokkeerde netwerkinterface-inspectie. Chromium niet uitgevoerd.
Praktijkcontrole in Home Assistant blijft open.



| Onderdeel | Op `main` | Herstelkandidaat (niet gemerged) | Automatisch getest | Praktisch getest |
| --- | --- | --- | --- | --- |
| Shared Agent Core | 0.2.0 | in 0.2.1 | ja | nee |
| Energy Agent | 0.2.0 (app), HACS v1.45.0 | 0.2.1 | ja | nee |
| Product Agent | 0.1 | 0.1.1 | ja | nee (alleen 0.1 eenmaal gedraaid) |
| Quality Agent | 0.1 | 0.2.0 | ja | host: ja · container: nee |
| Pitmaster Agent (`bbq_planner_card`) | 0.1 | 0.1.1 | ja | nee |
| Overige agents | roadmap | – | – | – |

Reviewstatus herstel: **REVIEW_READY**, niet VERIFIED. Zie [review/2026-12-13-remediation.md](review/2026-12-13-remediation.md). Geen productie-GO.

## 19 december 2026 — Energy Agent kaartkoppeling

Kandidaat met optionele lokale momentopname en HA-sensor voor de Energiehuis-kaart. De koppeling is standaard uit. Zie custom_components/energiehuis_energy_agent/README.md. Lokale tests en build gecontroleerd; installatie op een echte HA-host en browsertest blijven open. Geen release of installatie uitgevoerd.
