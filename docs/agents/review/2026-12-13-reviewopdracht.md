# Reviewopdracht voor ChatGPT — tweede onafhankelijke review (herstel agentprogramma)

Je bent de onafhankelijke reviewer. De ontwikkelaar (Claude Code) meldt alle 27 bevindingen als REVIEW_READY; ga daar niet van uit. Geen commits, merges, tags of releases. Gebruik geen GitHub Actions.

## Kandidaten (controleer eerst de HEAD)
| Deel | Bevindingen | Vergelijking |
| --- | --- | --- |
| r1 kern en isolatie | QUALITY-01, CORE-01..03 | https://github.com/eelbrethouwer-jpg/energiehuis_card/compare/3fd4d3f...0b4073b |
| r2 energiegegevens | ENERGY-01..04, 09, 10 | https://github.com/eelbrethouwer-jpg/energiehuis_card/compare/0b4073b...2875cb3 |
| r4 kwaliteit | QUALITY-02..05 | https://github.com/eelbrethouwer-jpg/energiehuis_card/compare/2875cb3...bebc2e8 |
| r5 financieel | ENERGY-05..08 | https://github.com/eelbrethouwer-jpg/energiehuis_card/compare/bebc2e8...c52a8c5 |
| r6 product | PRODUCT-01..04 | https://github.com/eelbrethouwer-jpg/energiehuis_card/compare/c52a8c5...107e8ae |
| r7 integratie en documentatie | versie 0.2.1, bewijs | https://github.com/eelbrethouwer-jpg/energiehuis_card/compare/107e8ae...fix/agents-r7-integration |
| Pitmaster | PITMASTER-01..05 | https://github.com/eelbrethouwer-jpg/bbq_planner_card/compare/c895eed...1297235 |

## Stukken (op branch `fix/agents-r7-integration`)
- `docs/agents/review/2026-12-13-remediation.md`: per bevinding oorzaak, oplossing, regels, tests, restrisico.
- `docs/agents/evidence/2026-12-13-remediation-evidence.md` en `evidence/remediation/*-before.txt`.
- Nieuwe tests: `tests/remediation-{core,isolation,energy,quality,finance,product}.test.cjs`, `bbq_planner_card/tests/pitmaster-herstel.mjs`.
- Besluiten D11–D16 in `docs/agents/DECISIONS.md`; hercontrole rechten in `PERMISSIONS.md`.

## Status
| ID | Ernst | Status | Commit |
| --- | --- | --- | --- |
| QUALITY-01 | BLOCKER | REVIEW_READY (praktijkbewijs isolatie BLOCKED) | `0b4073b` |
| CORE-01 | HOOG | REVIEW_READY | `0b4073b` |
| CORE-02 | MIDDEL | REVIEW_READY | `0b4073b` |
| CORE-03 | MIDDEL | REVIEW_READY | `0b4073b` |
| ENERGY-01 | HOOG | REVIEW_READY | `2875cb3` |
| ENERGY-02 | HOOG | REVIEW_READY | `2875cb3` |
| ENERGY-03 | HOOG | REVIEW_READY | `2875cb3` |
| ENERGY-04 | HOOG | REVIEW_READY | `2875cb3` |
| ENERGY-09 | HOOG | REVIEW_READY | `2875cb3` |
| ENERGY-10 | MIDDEL | REVIEW_READY | `2875cb3` |
| PITMASTER-01 | HOOG | REVIEW_READY | `1297235` |
| PITMASTER-02 | HOOG | REVIEW_READY | `1297235` |
| PITMASTER-03 | MIDDEL | REVIEW_READY | `1297235` |
| PITMASTER-04 | MIDDEL | REVIEW_READY | `1297235` |
| PITMASTER-05 | MIDDEL | REVIEW_READY | `1297235` |
| QUALITY-02 | HOOG | REVIEW_READY | `bebc2e8` |
| QUALITY-03 | HOOG | REVIEW_READY | `bebc2e8` |
| QUALITY-04 | MIDDEL | REVIEW_READY | `bebc2e8` |
| QUALITY-05 | MIDDEL | REVIEW_READY | `bebc2e8` |
| ENERGY-05 | MIDDEL | REVIEW_READY | `c52a8c5` |
| ENERGY-06 | MIDDEL | REVIEW_READY | `c52a8c5` |
| ENERGY-07 | MIDDEL | REVIEW_READY | `c52a8c5` |
| ENERGY-08 | LAAG | REVIEW_READY | `c52a8c5` |
| PRODUCT-01 | MIDDEL | REVIEW_READY | `107e8ae` |
| PRODUCT-02 | MIDDEL | REVIEW_READY | `107e8ae` |
| PRODUCT-03 | MIDDEL | REVIEW_READY | `107e8ae` |
| PRODUCT-04 | MIDDEL | REVIEW_READY | `107e8ae` |

## Controleer per bevinding
1. Is de oorspronkelijke fout echt opgelost, ook via andere paden?
2. Faalt de regressietest op de oude code en toetst hij het juiste?
3. Geen nieuwe bevoegdheden, netwerk- of schrijfpaden?
4. Bestaande functies behouden; wijzigingen aan bestaande tests terecht (tabel in het bewijsbestand)?
5. Horen de testresultaten bij de commit? Zijn de restrisico's volledig?
6. Oordeel per bevinding VERIFIED of CHANGES_REQUESTED, en per onderdeel GO / GO MET OPMERKINGEN / NO-GO. Meld wat je niet kon controleren of draaien.

## Niet uitgevoerd
Echte Home Assistant, iPhone, MEATER; Docker-build; echte containerisolatie; WebKit en Playwright-suites; TestLab; GitHub-CI.

## Open veiligheidsvragen
1. Zijn de isolatieproeven voldoende, en waar moet de Quality Agent draaien (container of VM)?
2. Moet `tests.run` een eigen effectklasse krijgen in de policy?
3. `GitHubReader` volgt redirects (Authorization vervalt cross-origin volgens de Fetch-standaard; niet zelf getest). Beter `manual`?
4. Is CLI-goedkeuring zonder versie acceptabel?
5. Is het vertrouwen in DNS voor lokale HA-namen acceptabel?
6. Zijn de Pitmaster-grenzen (verlaten sessie, temperatuurval 25 °C) juist, en is het genoeg dat alleen de agent de eenheid controleert en de app niet?
