# Testbewijs herstelronde — 13 december 2026

Eigen tests van de ontwikkelaar (Claude Code); geen onafhankelijke review.

## Omgeving
Windows 10 Home 10.0.19045 · Node v26.14.0 · tijdzone van de pc Europe/Amsterdam · geen npm-afhankelijkheden · Playwright, Docker en Podman niet aanwezig. De app-container gebruikt node:22; daarop is niet getest.

## energiehuis_card — code-commit `9382d88f63bf7870649f92c547cf687dbc89d20a`
| Commando | Exit | Tests | Geslaagd | Mislukt | Overgeslagen |
| --- | --- | --- | --- | --- | --- |
| `TZ=UTC node --test tests/*.test.cjs` | 0 | 718 | 716 | 0 | 2 |
| `TZ=Europe/Amsterdam node --test tests/*.test.cjs` | 0 | 718 | 718 | 0 | 0 |
| `node scripts/build.cjs --check` | 0 | | | | |
| `node scripts/build-agent-app.cjs --check` | 0 | | | | |
| `node --check energiehuis-card.js` | 0 | | | | |

De 2 overgeslagen UTC-tests zijn zomertijdtests die een lokale tijdzone vragen; ze draaien in de Amsterdam-run. TZ is per proces gezet (Git Bash geeft niet-UTC TZ niet door). Baseline vóór herstel (`3fd4d3f`): 649 tests, 0 mislukt.

## bbq_planner_card — commit `12972350b32c203c7fcb95f7c1f5449a4f05cc08`
- `node tests/pitmaster-herstel.mjs`: exit 0, 16/16. `node tests/pitmaster-agent.mjs`: exit 0, 9/9.
- Alle `tests/*.mjs` afzonderlijk gedraaid: 39 bestanden falen, op de oude `main` `c895eed` met dezelfde exitcode. 36 door een ontbrekende module (Playwright); `release-workflow`, `v5130-catalogus` (exit 1) en `v5-publication-guard-negative` (tijdslimiet 120 s) om een niet onderzochte reden. De overige bestanden slagen. De app zelf is niet gewijzigd.

## Vóór herstel (falende regressietests)
`remediation/core-before.txt`, `quality01-before.txt`, `energy-a-before.txt`, `quality-before.txt`, `finance-before.txt`, `product-before.txt`; Pitmaster: `bbq_planner_card/docs/agents-evidence/pitmaster-before.txt` (4/16 geslaagd). Enkele deeltests slaagden al op de oude code; iedere bevinding had minstens één falende test.

## Gewijzigde bestaande tests
| Test | Wijziging | Reden |
| --- | --- | --- |
| energy-agent(-core) | dubbele gelijke goedkeuring is geen fout meer | CORE-01 idempotentie |
| energy-agent-core | POST stuurt versie mee | ENERGY-09 |
| energy-agent-features | prijsfixture met tijdstip; recorderhistorie per kwartier | ENERGY-01/03 (oude verwachting legde de fout vast) |
| energy-agent-features | prognoseformule over verstreken tijd; vergelijking met kostendelen | ENERGY-05/06 |
| quality-agent | `hostExecution`; op de host geen hergebruik | QUALITY-01/03 |
| product-agent | titel tussen «» | PRODUCT-02 |
| pitmaster-agent | eenheid in fixtures; nieuwe reekssleutel | PITMASTER-02/04 |

Geen tests verwijderd.

## Handmatige browsercontrole
Ingebouwde browser van de Claude-app (Chromium-basis), lokale server op 127.0.0.1 met verzonnen gegevens, code van `fix/agents-r6-product`: agentpagina op 375×812 zonder horizontale schuifbalk; "Goedkeuren" leverde "Goedgekeurd (alleen vastgelegd)"; breed scherm getoond. Schermafbeeldingen zijn alleen in de sessie bekeken, niet als bestand bewaard. De melding "gewijzigd of verlopen" is niet in de browser uitgelokt.

## Mocks en fixtures
Home Assistant, GitHub, containerruntime (`tests/fixtures-agent/fake-runtime.cjs`) en MEATER zijn nagebootst. Procesgelijktijdigheid is met echte parallelle processen getest.

## Niet uitgevoerd
Echte Home Assistant, iPhone, MEATER · Docker-build en draaiende app · echte container- of VM-isolatie · WebKit en de Playwright-browsersuites · fysiek TestLab · GitHub-CI (er zijn nog geen PR's).
