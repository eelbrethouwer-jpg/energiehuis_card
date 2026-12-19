# Overdracht

**Gecontroleerde basis:** `main` `3fd4d3f` (13-12-2026). **Herstelkandidaat:** `fix/agents-r7-integration` (bevat r1, r2, r4, r5, r6); Pitmaster: `bbq_planner_card` `claude/pitmaster-review-herstel` `1297235`.

## Stand
Alle 27 reviewbevindingen hersteld en REVIEW_READY. Niets gemerged, getagd, gepubliceerd of geïnstalleerd.

- Matrix: [review/2026-12-13-remediation.md](review/2026-12-13-remediation.md)
- Bewijs: [evidence/2026-12-13-remediation-evidence.md](evidence/2026-12-13-remediation-evidence.md)
- Reviewopdracht: [review/2026-12-13-reviewopdracht.md](review/2026-12-13-reviewopdracht.md)

## Open
- Container- of VM-isolatie van de Quality Agent op een echte runtime bewijzen (QUALITY-01).
- Praktijktests: Home Assistant, iPhone, MEATER, Docker-build, browsersuites, TestLab.
- De op de Windows-pc draaiende agent (volgens Codex, 12-12) gebruikt nog oude code.
- HACS-agenttab werkt op iPhone niet (loopback); gebruik de Ingress-pagina.
- Open PR's #24, #64, #86, #87, #94, #95, #99: niet aangeraakt. HomeHub: niet aangeraakt.

## Eerstvolgende stap
Onafhankelijke herreview door ChatGPT; daarna besluit de eigenaar over merge en release.

## 19 december 2026 — Energy Agent praktijkcontrole

Basis `3e0be1e19c796f32b200014d9a5d3d64d788f770`. Zie
[agent/DOCTOR.md](../../agent/DOCTOR.md) voor de nieuwe alleen-lezen controle.
Een lokale HTTP-test met gesimuleerde HA-data doorloopt de bestaande
eenmalige analyse. De eigen HA-host is niet getest. De open herstel-PR #117
blijft apart. Geen merge, release of installatie uitgevoerd.
