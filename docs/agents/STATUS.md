# Status agentprogramma — 13 december 2026

| Onderdeel | Gebouwd | Automatisch getest | Praktisch getest | Gepubliceerd |
| --- | --- | --- | --- | --- |
| Energy Agent 0.1 (app) + runtime | ja (`main`) | ja | Windows-runtime leest echte HA (volgens Codex, 12-12); app niet | v1.45.0 |
| Energy Agent 0.2.0 + agentkern | ja (`main`, PR #110) | ja, zie `evidence/` en CI op de PR | **nee** | app-versie 0.2.0 op `main`; geen aparte GitHub-release |
| Quality Agent 0.1 | ja (`main`, PR #112) | ja | runs op `main`, laatst `3fd4d3f` (GO) | nee |
| Pitmaster Agent 0.1 | ja (`bbq_planner_card` `main`, PR #74) | ja, 9 controles met fixtures | alleen tegen een nagemaakte HA | nee |
| Product Agent 0.1 | ja (`main`, PR #111) | ja | één alleen-lezen run op de publieke repositories | nee |
| Overige agents | roadmap | – | – | – |

Reviewstatus 0.2.0: **RELEASED** (merge door eigenaar, 13-12-2026, `7524b86`; alle vijf PR-controles groen). Praktijkvalidatie staat open. Product Agent 0.1: **RELEASED** (PR #111, `71cc09e`). Quality Agent 0.1: **RELEASED** (PR #112, `3fd4d3f`). Pitmaster Agent 0.1: **RELEASED** op `main` van die repository (merge door eigenaar, PR #74; geen app-release).
