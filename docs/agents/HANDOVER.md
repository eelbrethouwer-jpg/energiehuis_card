# Overdracht

## Overdracht Energy Agent Beta · 2 januari 2027 · release 0.5.0-beta.27

Releasevoorstel op branch `claude/release-94`, basis `main` `5a9204a`.
Open: merge, bijwerken van kanaal `beta-apps` (gaat na de merge vanzelf), bijwerken van de app in Home Assistant en praktijkcontrole van het blok "Wasmachine en vaatwasser".

## Overdracht Energy Agent Beta · 1 januari 2027 · release 0.5.0-beta.26

Releasevoorstel op branch `claude/release-89`, basis `main` `3ebaae4`.
Open: merge, bijwerken van kanaal `beta-apps` (gaat na de merge vanzelf), bijwerken van de apps in Home Assistant en praktijkcontrole.

## Overdracht HACS-kaart · 1 januari 2027 · release 1.48.0

Releasevoorstel op branch `claude/release-73`, basis `main` `263f7f9`.
Open: merge, een afzonderlijk gereviewde publicatieworkflow voor v1.48.0 (niet in dit voorstel), en praktijkcontrole in Home Assistant en op de iPhone.

## Overdracht Energy Agent Beta · 31 december 2026 · sluipverbruik

Beta.22 (#178) en beta.23 (#180) zijn gemerged en gepubliceerd. Concept beta.24 met integratie 0.7.0 staat op branch `claude/ecstatic-cannon-opaviz`, basis `main` `9376ef1`.
Open: merge en release van beta.24, app en integratie bijwerken in Home Assistant, en controleren of de nachten van voor 29 december na de aanvullende import meetellen.
Eerstvolgende stap: na de update onder Energie nu bij "Welke nachten tellen mee" de redenen vergelijken met de bekende laadnachten.

## Overdracht Energy Agent Beta · 31 december 2026 · cv-ketel

Beta.21 is gemerged (#177) en gepubliceerd. Concept beta.22 met vijf HA-sensoren (integratie 0.6.0) staat op branch `claude/ecstatic-cannon-opaviz`, basis `main` `47fa390`.
Open: controle met echte gegevens (`scripts/boiler-check.cjs`), merge en release van beta.22, en bijwerken van app en integratie in Home Assistant.
Eerstvolgende stap: de verdeling van enkele dagen vergelijken met bekende momenten van douchen en verwarmen.

## Overdracht Energy Agent Beta · 30 december 2026 · vloerverwarming

Beta.19 is gemerged (#175) en gepubliceerd. Beta.20 met tien HA-sensoren (integratie 0.5.0) is gemerged (#176) en gepubliceerd.
Open: akkoord voor de vier template-helpers, controle met echte metingen, app-update in Home Assistant, en de weergave in Home Assistant (voorstel in [VLOERVERWARMING.md](../predictive-intelligence/VLOERVERWARMING.md)).
Eerstvolgende stap: helpers aanmaken; na enkele dagen de geleerde waarden vergelijken met een handmatige controle.

## Overdracht Energy Agent · 19 december 2026

PR #121 gemerged op `75b8b1b15b19a360bff5f7382038b9cd910ea540`.
Kaart 1.47.0 en app 0.4.0 voorbereid in aparte release-PR.
Build en syntax geslaagd, gerichte tests 7/7. UTC 703 geslaagd, 1 mislukt, 2 overgeslagen.
Amsterdam 705 geslaagd, 1 mislukt. QUALITY-01 faalt op geblokkeerde netwerkinterface-inspectie.
Chromium niet uitgevoerd door ontbrekende browser en geweigerde download.
Controleer na publicatie de afzonderlijke HA-app en HACS-kaart. Geen apparaatbediening.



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

## 19 december 2026 — Energy Agent kaartkoppeling

Kandidaat met optionele lokale momentopname en HA-sensor voor de Energiehuis-kaart. De koppeling is standaard uit. Zie custom_components/energiehuis_energy_agent/README.md. Lokale tests en build gecontroleerd; installatie op een echte HA-host en browsertest blijven open. Geen release of installatie uitgevoerd.
