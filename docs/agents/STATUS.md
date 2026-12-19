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

## 19 december 2026 — Energy Agent kaartkoppeling

Kandidaat met optionele lokale momentopname en HA-sensor voor de Energiehuis-kaart. De koppeling is standaard uit. Zie custom_components/energiehuis_energy_agent/README.md. Lokale tests en build gecontroleerd; installatie op een echte HA-host en browsertest blijven open. Geen release of installatie uitgevoerd.
