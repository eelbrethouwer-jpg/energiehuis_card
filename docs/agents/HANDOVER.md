# Overdracht

**Gecontroleerde basis:** `main` `3e0be1e` (13-12-2026). **Kandidaat:** `fix/agents-herstel-2`; Pitmaster: `bbq_planner_card` `claude/pitmaster-review-herstel` `d55da20` (PR #75).

## Stand
Nachtreview 1: 19 VERIFIED (statisch). Derde ronde gedaan: 7 REVIEW_READY, QUALITY-01 open (plan: [TESTLAB_QUALITY.md](TESTLAB_QUALITY.md)). Niet gemerged, getagd, gepubliceerd of geïnstalleerd.

- Matrix: [review/2026-12-13-remediation.md](review/2026-12-13-remediation.md)
- Bewijs: [evidence/2026-12-13-herstel2.md](evidence/2026-12-13-herstel2.md)

## Open
- Container- of VM-isolatie van de Quality Agent op een echte runtime bewijzen (QUALITY-01).
- Praktijktests: Home Assistant, iPhone, MEATER, Docker-build, TestLab.
- BBQ-app en -kaart: temperatuureenheid doorgeven en controleren (°F wordt nu als °C gelezen).
- De op de Windows-pc draaiende agent (volgens Codex, 12-12) gebruikt nog oude code.
- HACS-agenttab werkt op iPhone niet (loopback); gebruik de Ingress-pagina.
- Open PR's #24, #64, #86, #87, #94, #95, #99: niet aangeraakt. HomeHub: niet aangeraakt.

## Eerstvolgende stap
Onafhankelijke herreview van de exacte commits door ChatGPT; daarna besluit de eigenaar over merge en release.
