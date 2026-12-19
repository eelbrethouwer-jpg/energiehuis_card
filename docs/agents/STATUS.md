# Status agentprogramma — 13 december 2026

| Onderdeel | Op `main` | Herstelkandidaat (niet gemerged) | Automatisch getest | Praktisch getest |
| --- | --- | --- | --- | --- |
| Shared Agent Core | 0.2.0 | in 0.2.1 | ja | nee |
| Energy Agent | 0.2.0 (app), HACS v1.45.0 | 0.2.1 | ja | nee |
| Product Agent | 0.1 | 0.1.1 | ja | nee (alleen 0.1 eenmaal gedraaid) |
| Quality Agent | 0.1 | 0.2.0 | ja | host: ja · container: nee |
| Pitmaster Agent (`bbq_planner_card`) | 0.1 | 0.1.1 | ja | nee |
| Overige agents | roadmap | – | – | – |

Reviewstatus herstel: **REVIEW_READY**, niet VERIFIED. Zie [review/2026-12-13-remediation.md](review/2026-12-13-remediation.md). Geen productie-GO.

## 19 december 2026 — Energy Agent praktijkcontrole

Een alleen-lezen diagnose-CLI en een lokale integratietest zijn voorbereid.
De bestaande runtime en HACS-kaart blijven ongewijzigd. De diagnose controleert
vier kernbronnen en toont ontbrekende of verouderde optionele bronnen.
Praktijktest op de eigen HA-host en installatie zijn nog open.
