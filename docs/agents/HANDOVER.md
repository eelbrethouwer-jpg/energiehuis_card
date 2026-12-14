# Overdracht

**Vierde ronde (14-12-2026):** Energiehuis `claude/herstel-4-core03` (bouwt voort op `fix/agents-herstel-2` `f370c25`); BBQ `claude/upbeat-noether-6ke2re` (bouwt voort op `claude/kaart-temperatuureenheid` `e9f17aa` en PR #75 `78b7e67`). Bewijs: [evidence/2026-12-14-herstel4.md](evidence/2026-12-14-herstel4.md). Voorbereidingspakketten: [testlab/HANDLEIDING.md](testlab/HANDLEIDING.md), [energy/INSTALLATIE_EN_ACCEPTATIE.md](energy/INSTALLATIE_EN_ACCEPTATIE.md), [product/INSTALLATIE.md](product/INSTALLATIE.md), [voorbereiding/](voorbereiding/).

**Eerdere basis:** `main` `3e0be1e` (13-12-2026). **Kandidaat ronde 3:** `fix/agents-herstel-2`; Pitmaster: `bbq_planner_card` `claude/pitmaster-review-herstel` `d55da20` (PR #75).

## Stand
Nachtreview 1: 19 VERIFIED (statisch). Derde ronde gedaan: 7 REVIEW_READY, QUALITY-01 open (plan: [TESTLAB_QUALITY.md](TESTLAB_QUALITY.md)). Niet gemerged, getagd, gepubliceerd of geïnstalleerd.

- Matrix: [review/2026-12-13-remediation.md](review/2026-12-13-remediation.md)
- Bewijs: [evidence/2026-12-13-herstel2.md](evidence/2026-12-13-herstel2.md)

## Open
- Container- of VM-isolatie van de Quality Agent op een echte runtime bewijzen (QUALITY-01).
- Praktijktests: Home Assistant, iPhone, MEATER, Docker-build, TestLab.
- BBQ-app en -kaart: eenheidsnormalisatie staat in de kandidaat `claude/kaart-temperatuureenheid`/`claude/upbeat-noether-6ke2re` (nog niet gemerged, nog niet beoordeeld; echte HA/MEATER niet getest).
- Energy Agent: 7-dagen read-only proef voorbereid, niet geïnstalleerd (`energy/INSTALLATIE_EN_ACCEPTATIE.md`).
- ENERGY-06: bestaande historische `actualEur`-claims nog niet als legacy gelabeld.
- De op de Windows-pc draaiende agent (volgens Codex, 12-12) gebruikt nog oude code.
- HACS-agenttab werkt op iPhone niet (loopback); gebruik de Ingress-pagina.
- Open PR's #24, #64, #86, #87, #94, #95, #99: niet aangeraakt. HomeHub: niet aangeraakt.

## Eerstvolgende stap
Onafhankelijke herreview van de exacte commits door ChatGPT; daarna besluit de eigenaar over merge en release.
