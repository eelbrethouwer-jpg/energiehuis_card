# Status agentprogramma — 13 december 2026

| Onderdeel | Gebouwd | Automatisch getest | Praktisch getest | Gepubliceerd |
| --- | --- | --- | --- | --- |
| Energy Agent 0.1 (app) + runtime | ja (`main`) | ja | Windows-runtime leest echte HA (volgens Codex, 12-12); app niet | v1.45.0 |
| Energy Agent 0.2.0 + agentkern | ja (`main`, PR #110) | ja, zie `evidence/` en CI op de PR | **nee** | app-versie 0.2.0 op `main`; geen aparte GitHub-release |
| Quality Agent 0.1 | ja, branch `feature/quality-agent-v01` | ja | één run op `main` `7524b86` (GO) | nee |
| Product Agent 0.1 | ja (`main`, PR #111) | ja | één alleen-lezen run op de publieke repositories | nee |
| Quality Agent | roadmap | – | – | – |
| Overige agents | roadmap | – | – | – |

Reviewstatus 0.2.0: **RELEASED** (merge door eigenaar, 13-12-2026, `7524b86`; alle vijf PR-controles groen). Praktijkvalidatie staat open. Product Agent 0.1: **RELEASED** (PR #111, `71cc09e`). Quality Agent 0.1: **REVIEW_READY**.
