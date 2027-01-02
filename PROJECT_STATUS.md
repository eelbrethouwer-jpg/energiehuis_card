# PROJECT_STATUS — Energiehuis

## Energy Agent Beta 0.5.0-beta.27 · releasevoorstel · beste moment voor wasmachine en vaatwasser

- **Basis:** `main` `5a9204a` (#188 gemerged); branch `claude/release-94`. Akkoord van de eigenaar op 2027-01-02 (cockpit: Merge en release).
- **Gebouwd:** blok "Wasmachine en vaatwasser" op Overzicht: per programma het voordeligste startmoment voor morgenochtend en het verschil met nu starten, alleen met bevestigde prijzen. Er wordt niets geschakeld (#188). De gewone app (0.4.0), integratie 0.7.0, Infrastructure Agent 0.1.0-beta.2 en HACS-kaart 1.48.0 zijn niet veranderd.
- **Automatisch getest:** met verzonnen gegevens; aantallen en commit staan in de release-PR.
- **Praktisch getest:** nog niet, ook niet op een telefoon.
- **Niet gemeten:** kWh en duur per programma zijn vaste aannames; eigen waarden instellen kan nog niet.
- **Bekend:** `tests/browser/agent-savings.cjs` ("overloop beta 320") en `agent-app-ingress` (tijdslimiet) slagen ook zonder #188 niet.
- **Review:** geen onafhankelijke review van #188.
- **Gepubliceerd:** nog niet. Kanaal `beta-apps` wordt na de merge bijgewerkt.

## Energy Agent Beta 0.5.0-beta.26 · releasevoorstel · start ook bij een beschadigd bestand met laadadviezen

- **Basis:** `main` `3ebaae4` (#186 gemerged); branch `claude/release-89`. Akkoord van de eigenaar op 2027-01-01 (cockpit: Merge en release).
- **Gebouwd:** een afgekapt of leeg `beta-predictive.json` blokkeert de start niet meer; het oude bestand blijft bewaard en Beheer → Diagnostiek meldt het (#186). Sinds beta.25 is ook Infrastructure Agent 0.1.0-beta.2 (#160) samengevoegd; zie hieronder. De gewone app (0.4.0), integratie 0.7.0 en HACS-kaart 1.48.0 zijn niet veranderd. #185 wijzigt alleen een projectregel.
- **Automatisch getest:** met verzonnen gegevens en een nagebootste Home Assistant; aantallen en commit staan in de release-PR.
- **Praktisch getest:** nog niet.
- **Bekend:** `tests/browser/agent-savings.cjs` mislukte bij #186 op "overloop beta 320", ook zonder die wijziging.
- **Gepubliceerd:** ja, kanaal `beta-apps` `d6ef54b` (gecontroleerd op 2027-01-02).

## Infrastructure Agent 0.1.0-beta.2 · gemerged (#160) · op `beta-apps`

- **Basis:** `main` `96ad410`; branch `feature/infrastructure-agent-beta2`, samengevoegd als `062166d`.
- **Gewijzigd:** een VM die volgens Proxmox vol lijkt, geeft geen blijvende waarschuwing meer maar hooguit één tip; Proxmox telt cache mee. Dashboardtegel “Vrij geheugen” vervangen door “RAM in gebruik”.
- **Aanleiding:** op de echte server stonden VM 100 en 103 op 97 % en 99 %, terwijl er binnenin 44 % en 55 % beschikbaar was.
- **Automatisch getest:** `78a2eed`; aantallen staan in #160.
- **Praktisch getest:** de app en het nieuwe dashboard nog niet.
- **Review:** volgens #160 door Codex: eerst NO-GO op `3c89528`, na herstel GO MET OPMERKINGEN op `78a2eed`.
- **Gepubliceerd:** ja, kanaal `beta-apps` `d6ef54b`.

## HACS-kaart 1.48.0 · releasevoorstel · zonnepanelencheck en weekpieken

- **Basis:** `main` `263f7f9` (#163 gemerged); branch `claude/release-73`. Akkoord van de eigenaar op 2027-01-01 (cockpit: Merge en release).
- **Gebouwd:** zonnepanelen-gezondheidscheck (#163) en weekpieken tegenover de 40 A (#155, hersteld in #179). Alleen lezen. De Energy Agent-app (Beta 0.5.0-beta.25) en integratie zijn niet veranderd.
- **Automatisch getest:** met verzonnen gegevens; aantallen en commit staan in de release-PR.
- **Praktisch getest:** nog niet.
- **Niet gedaan:** geen nieuwe onafhankelijke review van #163 en #179 bij dit voorstel.
- **Gepubliceerd:** nog niet. Er is nog geen publicatieworkflow voor v1.48.0; alleen samenvoegen brengt de versie niet in HACS.

## Energy Agent Beta 0.5.0-beta.25 · releasevoorstel · sluipverbruik als de huissensor 's nachts zwijgt

- **Basis:** `main` `f34a4e1` (#182 gemerged); branch `claude/cockpit-issue-129`. Akkoord van de eigenaar op 2026-12-31 om samen te voegen en te publiceren.
- **Gebouwd:** nachtkwartieren berekend uit net min laadpaal zonder praktijk, opnieuw inlezen bij een andere sensor, duidelijkere redenen en een advies bij een zwijgende huissensor. De gewone app blijft 0.4.0; integratie 0.7.0 is niet gewijzigd.
- **Automatisch getest:** met verzonnen gegevens; aantallen en commit staan in de release-PR.
- **Praktisch getest:** nog niet.
- **Gepubliceerd:** nog niet. Home Assistant ziet de nieuwe versie pas na de merge en het bijwerken van kanaal `beta-apps`.

## Energy Agent Beta 0.5.0-beta.24 · gepubliceerd 2026-12-31 · deels bruikbare nachten en sluipverbruik als HA-sensor

- **Basis:** `main` `9376ef1` (#180 gemerged); branch `claude/ecstatic-cannon-opaviz`. Voorstel door de eigenaar goedgekeurd op 2026-12-31; merge, release en wijzigingen in Home Assistant vragen apart akkoord.
- **Oorzaak ontbrekende nachten:** de praktijkmeter zit pas sinds beta.16 (29 december) in de historie en werd niet alsnog ingelezen. Nagespeeld met verzonnen gegevens; niet bevestigd op het historiebestand van de eigenaar.
- **Gebouwd:** laden kost alleen kwartieren, vergelijking per tijdvak, reden per nacht, aanvullende import, optie `publish_standby_snapshot` en integratie 0.7.0. De gewone app blijft 0.4.0.
- **Automatisch getest:** met verzonnen gegevens; aantallen en commit staan in de PR.
- **Praktisch getest:** door de eigenaar op 2026-12-31: alle 14 nachten `few_measurements`, omdat de huissensor 's nachts zwijgt. Zie beta.25.
- **Gepubliceerd:** ja, kanaal `beta-apps` `e42c06d`.

## Energy Agent Beta 0.5.0-beta.23 · gepubliceerd 2026-12-31 · sluipverbruik per week

- **Basis:** PR #172 (`claude/cockpit-60`, `e20752f`) samengevoegd met actuele `main`, plus herstel van twee bevindingen uit review 4: vergelijken met dezelfde weekdag en importvensters op kwartiergrenzen.
- **Status:** gebouwd en automatisch getest met verzonnen gegevens; niet praktisch getest, niet onafhankelijk herbeoordeeld. De eigenaar gaf akkoord voor merge en publicatie op `beta-apps` na groene GitHub-checks. De gewone app blijft 0.4.0.

## HACS-kaart · concept · weekpieken en de 40 A: drie punten uit review 3 (gemerged, #179)

- **Basis:** `main` `cb1ec4d` (#178 gemerged); branch `claude/ecstatic-cannon-opaviz`. Herstelt de open bevindingen op PR #155 (`c1d961c`): lopend uur, meetdekking en de grens van 60 seconden.
- **Status:** gebouwd en automatisch getest; niet praktisch getest, niet onafhankelijk herbeoordeeld, niet uitgebracht. `EH_VERSION` blijft 1.47.0; de weekpieken zitten nog niet in een release.

## Energy Agent Beta 0.5.0-beta.22 · gepubliceerd 2026-12-31 · cv-ketel als HA-sensoren

- **Basis:** `main` `47fa390` (#177 gemerged); branch `claude/ecstatic-cannon-opaviz`. Opdracht van de eigenaar op 2026-12-31; merge, release en wijzigingen in Home Assistant vragen apart akkoord.
- **Gebouwd:** optie `publish_boiler_snapshot` (standaard uit) en integratie 0.6.0 met vijf sensoren. De gewone app (0.4.0) en de HACS-kaart zijn niet veranderd.
- **Automatisch getest:** met verzonnen gegevens; aantallen en commit staan in de PR.
- **Praktisch getest:** nog niet.
- **Gepubliceerd:** ja, kanaal `beta-apps` `b757f7a`.

## Energy Agent Beta 0.5.0-beta.21 · gepubliceerd 2026-12-31 · cv-ketel: warmtevraag tegenover gas

- **Basis:** `main` `040ab74` (#176 gemerged); branch `claude/ecstatic-cannon-opaviz`. Opdracht van de eigenaar op 2026-12-31; merge, release en wijzigingen in Home Assistant vragen apart akkoord.
- **Gebouwd:** gas per dag in drie delen, starts en looptijd, schatting van douches, advies bij pendelen en verwarmingsgas in het bestaande weermodel. De gewone app (0.4.0), de integratie (0.5.0) en de HACS-kaart zijn niet veranderd.
- **Automatisch getest:** met verzonnen reeksen; aantallen en commit staan in de PR.
- **Praktisch getest:** de eigenaar meldt dat de berekening zonder douches klopt met 9 dagen echte geschiedenis; ophalen en douches zijn nog niet gecontroleerd.
- **Gepubliceerd:** ja, kanaal `beta-apps` `4b04363`.

## Energy Agent Beta 0.5.0-beta.20 · gepubliceerd 2026-12-31 · vloerverwarming als HA-sensoren

- **Basis:** `main` `1146dd9` (#175 gemerged); branch `claude/ecstatic-cannon-opaviz`. Akkoord van de eigenaar op 2026-12-31 om te bouwen en te publiceren. Wijzigingen in Home Assistant vragen apart akkoord.
- **Gebouwd:** optie `publish_floor_snapshot` (standaard uit) en integratie 0.5.0 met tien sensoren. De gewone app (0.4.0) en de HACS-kaart zijn niet veranderd.
- **Automatisch getest:** met verzonnen gegevens; aantallen en commit staan in de PR.
- **Praktisch getest:** nog niet.
- **Gepubliceerd:** ja, kanaal `beta-apps` `1dc2274`.

## Energy Agent Beta 0.5.0-beta.19 · gepubliceerd 2026-12-30 · temperatuur tegenover stroomverbruik van de vloerverwarming

- **Basis:** `main` `1c0b202` (#174 gemerged); branch `claude/ecstatic-cannon-opaviz`. Opdracht van de eigenaar op 2026-12-30; akkoord om uit te brengen en te publiceren op dezelfde dag. Wijzigingen in Home Assistant vragen apart akkoord.
- **Gebouwd:** schatting van het badkamerverbruik per dag, praktijkverwarming apart waar dat kan, vier soorten adviezen en een blok op Overzicht. De gewone app (0.4.0), de integratie (0.4.0) en de HACS-kaart zijn niet veranderd.
- **Automatisch getest:** met verzonnen reeksen, inclusief het controlescript `scripts/floor-heating-check.cjs`; aantallen en commit staan in de PR.
- **Praktisch getest:** nog niet. De vier template-helpers bestaan nog niet; zonder die helpers blijft het badkamerverbruik leeg.
- **Gepubliceerd:** ja, kanaal `beta-apps` `2e53b51`.

## Energy Agent Beta 0.5.0-beta.18 · gepubliceerd · jaarvergelijking houdt rekening met de kou

- **Basis:** `main` `0614fd6` (#171 gemerged); branch `fix/beta-jaarvergelijking-weer`. Akkoord van de eigenaar op 2026-12-30 om uit te brengen.
- **Gebouwd:** gascorrectie met de landelijke temperatuur van Open-Meteo, stroom en praktijkruimte als neutrale mededeling met de buitentemperatuur van beide jaren. De gewone app (0.4.0), de integratie (0.4.0) en de HACS-kaart zijn niet veranderd.
- **Automatisch getest:** aantallen en commit staan in de PR.
- **Praktisch getest:** nagerekend met het echte verbruik van 28 t/m 30 december; nog niet in Home Assistant.
- **Gepubliceerd:** ja, kanaal `beta-apps` `ef4d8ec`.

## Energy Agent Beta 0.5.0-beta.17 · gepubliceerd 2026-12-29 · prijsverwachting als HA-sensor

- **Basis:** `main` `dd784c1` (#170 gemerged); branch `feature/beta-prijsverwachting-delen`. Akkoord van de eigenaar op 2026-12-29 om aan te passen en te publiceren.
- **Gebouwd:** optie `publish_price_snapshot` (standaard uit) en integratie 0.4.0 met `sensor.energiehuis_energy_agent_prijsverwachting`. De voorspelling zelf en de gewone app (0.4.0) zijn niet veranderd.
- **Automatisch getest:** aantallen en commit staan in de PR.
- **Praktisch getest:** nog niet.
- **Gepubliceerd:** ja, kanaal `beta-apps` `3247d8a`.

## Energy Agent Beta 0.5.0-beta.16 · gepubliceerd 2026-12-29 · praktijk niet meer als huisverbruik gemeld

- **Basis:** `main` `470d1b0` (#169 gemerged); branch `claude/cockpit-issue-129`. Akkoord van de eigenaar op 2026-12-29 om samen te voegen en te publiceren.
- **Gebouwd:** praktijkruimte van het huisverbruik afgetrokken in meldingen en weervergelijking. De rekenkern is gedeeld met de gewone app; die blijft 0.4.0 en krijgt de correctie pas bij een eigen release.
- **Automatisch getest:** aantallen en commit staan in de release-PR.
- **Praktisch getest:** aanleiding was een onterechte melding in Home Assistant; de correctie zelf is daar nog niet gecontroleerd.
- **Gepubliceerd:** ja, kanaal `beta-apps` `d1d871b`.

## Energy Agent Beta 0.5.0-beta.15 · gepubliceerd 2026-12-29 · gas en huisverbruik bij buitentemperatuur

- **Basis:** `main` `e5247a8` (#167 gemerged); branch `claude/cockpit-issue-129`. Akkoord van de eigenaar op 2026-12-29 om samen te voegen en te publiceren.
- **Gebouwd:** dezelfde vergelijking als voor de praktijkruimte, nu ook voor gas en huisverbruik zonder auto. De gewone app blijft 0.4.0, de integratie 0.3.0 en de HACS-kaart wordt niet uitgebracht.
- **Automatisch getest:** aantallen en commit staan in de release-PR.
- **Praktisch getest:** niet met echte metingen en niet op een echte Home Assistant.
- **Gepubliceerd:** ja, kanaal `beta-apps` `a54e9c1`.

## Energy Agent Beta 0.5.0-beta.14 · gepubliceerd 2026-12-29 · praktijkadvies bij buitentemperatuur

- **Basis:** `main` `dfc50ef` (#165 gemerged); branch `claude/cockpit-issue-129`. Akkoord van de eigenaar op 2026-12-29 om samen te voegen en te publiceren.
- **Gebouwd:** praktijkverbruik tegenover normaal bij die buitentemperatuur, blok Adviezen op Overzicht en de optionele adviezensensor (`publish_advice_snapshot`, integratie 0.3.0). De gewone app blijft 0.4.0 en de HACS-kaart wordt niet uitgebracht.
- **Automatisch getest:** aantallen en commit staan in de release-PR.
- **Praktisch getest:** niet met echte metingen en niet op een echte Home Assistant.
- **Gepubliceerd:** ja, kanaal `beta-apps` `6475d35`.

## Energy Agent Beta 0.5.0-beta.13 · gepubliceerd 2026-12-29 · prijsverwachting met wind en zon

- **Basis:** `main` `d645fc4` (#162 gemerged); branch `claude/cockpit-issue-129`. Akkoord van de eigenaar op 2026-12-28 om te publiceren als de test met de echte weerbron goed is.
- **Gebouwd:** openbare wind- en zonverwachting (Open-Meteo, optie `weather_forecast`), dagelijkse toets van drie methoden, geleerd prijsniveau, bandbreedte uit gemeten fouten en volledige beoordeling van adviezen. Alleen de Beta; de gewone app blijft 0.4.0 en de HACS-kaart wordt niet uitgebracht.
- **Automatisch getest:** aantallen en commit staan in de release-PR.
- **Test met echt weer (29-12-2026):** antwoord volledig. Fout twee dagen vooruit 5,8 ct tegen 6,9 ct oud (12 nov – 29 dec, openbare marktprijzen). De winst komt vooral van de correctie op recente prijzen; het voordeel van wind en zon is nog onzeker.
- **Praktisch getest:** niet op een echte Home Assistant.
- **Gepubliceerd:** ja, kanaal `beta-apps` `d2f2b79`.

## Infrastructure Agent 0.1.0-beta.1 · gemerged · op betakanaal

- **Gebouwd:** alleen-lezen agent, HA-dashboard en installatieplan voor de Proxmox-server (#159, merge `d7198b7`); het betakanaal bevat twee apps sinds `fae37ea`. Kaart, HACS-bundel en bestaande Energy-apps ongewijzigd.
- **Review:** Codex gaf GO op de code van commit `c270f56`.
- **Praktisch getest:** het dashboard draait op de echte Home Assistant met echte Proxmox-cijfers. De app is lokaal met Docker gebouwd en gestart tegen een nagebootste Home Assistant, maar nog niet op de echte server geïnstalleerd; rollback niet beproefd.
- **Gepubliceerd:** ja, als bèta op `beta-apps`; geen tag of release.

## Energy Agent Beta 0.5.0-beta.12 · releasevoorstel · cockpitopdracht 47

- **Basis:** `main` `59e8f44`; branch `claude/release-47`. Releaseakkoord van de eigenaar in de cockpit (Merge en release) op 2026-12-28.
- **Gebouwd:** laadplannen per Cupra-sessie naast elkaar vergelijken, en het prijsvak waarin de vertrektijd valt telt mee tot aan vertrek (cockpitopdracht 14, #148, gemerged als `59e8f44`). Alleen advies; geen nieuwe schrijfacties; HACS-kaart ongewijzigd. De code voor de gewone app (kaart "Cupra laadplanning") staat op `main`, maar die app is niet uitgebracht en blijft 0.4.0. Sinds de vorige release is ook het onderzoek naar een eigen AI-provider toegevoegd (cockpitopdracht 32, #149, alleen documentatie; advies: nu nog niet aansluiten).
- **Automatisch getest:** aantallen en commit staan in de release-PR. Voor #148 faalde de browsertest `agent-savings` op "overloop beta 320" (bekend sinds vóór #150); de controles daarna in die test zijn niet gedraaid. Chromium is gedraaid met Playwright 1.63.0, niet 1.56.1. De live-tarievenvariant van `stroomvergelijker` is bij het herstel niet gedraaid.
- **Praktisch getest:** niet op een echte Home Assistant of iPhone. #149 heeft geen model gedraaid.
- **Gepubliceerd:** nog niet. Home Assistant ziet de nieuwe versie pas na de merge en het bijwerken van kanaal `beta-apps`.

## Energy Agent Beta 0.5.0-beta.11 · releasevoorstel · cockpitopdracht 34

- **Basis:** `main` `3523645`; branch `claude/release-34`. Releaseakkoord van de eigenaar in de cockpit (Merge en release) op 2026-12-25.
- **Gebouwd:** de maandprognose meet per dag de fout in de voorspelde stroomkosten en gebruikt het weekdagpatroon als dat aantoonbaar beter is (cockpitopdracht 33, #150, gemerged als `3523645`). Geen nieuwe opslag of schrijfacties; HACS-kaart ongewijzigd. De code voor de gewone app ("Voorspelling leren" op de Agent-pagina) staat op `main`, maar die app is niet uitgebracht en blijft 0.4.0.
- **Automatisch getest:** aantallen en commit staan in de release-PR. Voor #150 faalde de browsertest `agent-savings` op "overloop beta 320" (statuslabel steekt op 320 px 5 px uit), ook op `main` zonder #150; de controles daarna zijn niet gedraaid.
- **Praktisch getest:** niet op een echte Home Assistant. Een betere voorspelling is op echte data niet bewezen.
- **Gepubliceerd:** nog niet. Home Assistant ziet de nieuwe versie pas na de merge en het bijwerken van kanaal `beta-apps`.

## Energy Agent Beta 0.5.0-beta.10 · releasevoorstel · cockpitopdracht 12

- **Basis:** `main` `fdd741a`; branch `claude/release-12`. Releaseakkoord van de eigenaar in de cockpit (Merge en release) op 2026-12-23.
- **Gebouwd:** bij de besparingsvergelijking staat per reden uitgelegd waarom een laadsessie niet meetelt (cockpitopdracht 11, #145, gemerged als `fdd741a`). Berekeningen, grenzen en HACS-kaart ongewijzigd. De code voor de gewone app (uitleg per sessie onder "Eerdere laadplannen") staat op `main`, maar die app is niet uitgebracht en blijft 0.4.0.
- **Automatisch getest:** aantallen en commit staan in de release-PR.
- **Praktisch getest:** niet op een echte Home Assistant. Chromium is voor #145 gedraaid met Playwright 1.63.0, niet 1.56.1.
- **Gepubliceerd:** nog niet. Home Assistant ziet de nieuwe versie pas na de merge en het bijwerken van kanaal `beta-apps`.

## Energy Agent · besparing aantonen · cockpitopdracht 10 · gemerged (#143)

- **Basis:** `main` `2d7f1c0`; branch `claude/cockpit-10`; gemerged als `0d049b1`. Opgenomen in Energy Agent Beta 0.5.0-beta.9; de gewone app blijft 0.4.0.
- **Gebouwd:** voorspelde besparing per laadsessie naast de gemeten uitkomst en een referentie (direct laden), op de Agent-pagina en in de Beta. Alleen-lezen; HACS-kaart ongewijzigd.
- **Review:** Codex gaf NO-GO op `d86c55a`. Hersteld in dezelfde PR: kosten en referentie per kwartier, één laadplan voor voorspelling en opvolging, strengere datavolledigheid. Codex bevestigde P1-01 en P1-02 op `7881ea8`; P1-03 (opvolging naar werkelijke overlapduur) is bevestigd op `a737472`. P1-04 (doorgetrokken recorderwaarden telden als gemeten) is hersteld en met GO bevestigd op `340afaa`.
- **Praktisch getest:** nog niet op een echte Home Assistant. Testresultaten staan in de PR.

## Energy Agent · geldigheid per soort bron (issue #129) · gemerged (#142)

- **Basis:** `main` `2d7f1c0333967498d769ee2c486f441494b14cbe`; branch `claude/cockpit-issue-129`.
- **Gebouwd:** eigen limiet voor prijs, dagtellers en stilstaande laadpaal; onbewezen bereikbaarheid blijft onbekend. Standaard voor `gasToday` is `sensor.gas_vandaag`; eigen app-opties blijven staan. HACS-kaart en versienummers ongewijzigd.
- **Automatisch getest:** aantallen en commit staan in de PR.
- **Praktisch getest:** niet op een echte Home Assistant.
- **Gepubliceerd:** opgenomen in Energy Agent Beta 0.5.0-beta.9; de gewone app blijft 0.4.0.

## Energy Agent · inzichten en laadadvies · release 1.47.0 voorbereid

- Functies gemerged via PR #121, merge `75b8b1b15b19a360bff5f7382038b9cd910ea540`.
- Kaart 1.47.0 en app 0.4.0. Prognose, laadscenario’s en geschatte besparing blijven alleen-lezen.
- Gerichte tests 7/7. UTC 703 geslaagd, 1 mislukt, 2 overgeslagen. Amsterdam 705 geslaagd, 1 mislukt.
- QUALITY-01 faalt door geblokkeerde netwerkinterface-inspectie in deze testomgeving. Chromium niet uitgevoerd wegens ontbrekende browser en geweigerde download.
- Praktijkcontrole op Home Assistant blijft open. Publicatie via handmatige releaseworkflow.


## Herstel agentprogramma — 13 december 2026 · REVIEW_READY, niet gemerged

- **Basis:** `main` `3fd4d3f`; kandidaat `fix/agents-r7-integration`.
- **Gebouwd:** herstel van 27 reviewbevindingen (Energy 0.2.1, Product 0.1.1, Quality 0.2.0; Pitmaster 0.1.1 in `bbq_planner_card`). HACS-kaart ongewijzigd.
- **Automatisch getest:** 718 tests, 0 mislukt (UTC: 2 zomertijdtests overgeslagen; Amsterdam: geen).
- **Niet getest:** echte Home Assistant, iPhone, MEATER, Docker, browsersuites, TestLab.
- **Gepubliceerd:** niets. Details: `docs/agents/HANDOVER.md`.

---

## Energy Agent 0.2.0 — 13 december 2026 · gemerged (PR #110)

- **Basis:** `main` `7524b86`.
- **Gebouwd:** gedeelde agentkern, historie, patronen, 30/40 kWh-laadplanning, maandprognose, evaluatie, nieuwe Ingress-pagina; Home Assistant blijft alleen-lezen. HACS-kaart ongewijzigd.
- **Automatisch getest:** zie `docs/agents/evidence/`.
- **Praktisch getest:** niet op echte Home Assistant, iPhone of TestLab.
- **Gepubliceerd:** app-versie 0.2.0 staat op `main`; geen nieuwe HACS-release. Details: `docs/agents/HANDOVER.md`.

---

## Releasevoorbereiding v1.45.0 — 12 december 2026

- **Basis:** `main` `78cee7294512a93baf488f8e85ba820752215647`; PR #106 en #107 gemerged na groene controles.
- **Inhoud:** nieuw versielabel voor de HACS-kaart, uitleg over de aparte Home Assistant-app en release notes zonder privébedrag of ruwe lokale status-URL.
- **Praktisch getest:** de app is nog niet op Home Assistant of een fysieke iPhone geïnstalleerd; daarom blijft hij als experimenteel aangeduid. De Windows-agent is na eerdere netwerkwaarschuwingen weer actief; de retry-fix draait daar nog niet.

---

## Home Assistant-verbindingsherstel — 12 december 2026 · gemerged

- **Basis:** PR #107 gemerged naar `main` `78cee7294512a93baf488f8e85ba820752215647` na groene repositorychecks.
- **Gebouwd:** bij een korte time-out, netwerkfout of HTTP 502/503/504 probeert de alleen-lezende HA-aanvraag één keer opnieuw. HTTP 401 wordt direct gemeld. De wachttijd per poging is 20 seconden; herhaalde waarschuwingen bij dezelfde storing verschijnen hoogstens eens per vijf minuten.
- **Praktisch getest:** de draaiende Windows-agent had na gemelde time-outs weer een recente heartbeat en status `active`. De verbeterde code is nog niet op die Windows-agent geïnstalleerd.

---

## Energy Agent op iPhone — 12 december 2026 · gemerged, installatie nog nodig

- **Basis:** PR #106 gemerged naar `main` `2e0f80c369bd7b35436fe061efe84c83fbc10f0f` na groene repositorychecks.
- **Gebouwd:** een afzonderlijke Home Assistant-app met Ingress-statuspagina, lokaal geheugen en dezelfde alleen-lezende analyseruntime. De bestaande kaart vermeldt hoe de iPhone-pagina te openen is. Er wordt geen thuisnetwerkpoort gepubliceerd; de statusserver accepteert uitsluitend de Ingress-gateway. Laden bedienen en Home Assistant-schrijfacties blijven afwezig.
- **Automatisch getest:** mock-HA, verpakking en gatewaybeperking; UTC 599 geslaagd, 2 overgeslagen; Amsterdam 601 geslaagd; Edge op telefoon-, tablet- en desktopbreedte. Vijf repositorychecks op PR-HEAD `2fd9b206329cf8cbcf7b8041bbb49e8c030ba4bb` groen.
- **Praktisch getest:** nog niet op de echte Home Assistant-installatie of fysieke iPhone. Docker/TestLab is in deze werkomgeving niet beschikbaar.
- **Grenzen:** dit is een aparte Home Assistant-zijbalkpagina; de Agent-tab in de HACS-kaart kan het Windows-loopbackadres op iPhone nog steeds niet rechtstreeks laden. De app vereist een privé ingesteld HA-token en Supervisor (HA OS of Supervised). De app is experimenteel tot praktische installatie bevestigd is.

---

## Release v1.44.0 — 12 december 2026 · gepubliceerd

- **Bron van waarheid:** `main` `7a08dfc54523c1369f3f574393ccbfd6c8a39ea3`; PR #102 en #103 gemerged. GitHub-tag `v1.44.0` wijst naar deze commit en de stabiele release is gepubliceerd.
- **Gebouwd:** zelfstandige alleen-lezen Energy Agent met periodieke analyses, bewaard advies en lokaal statusendpoint; Agent-tab met status, meetgegevens, laadadvies en expliciet gelabelde gesimuleerde besparingskans.
- **Automatisch getest:** Node 595/597 in UTC (2 overgeslagen) en 597/597 in Europe/Amsterdam; lokale Edge immersive-browsercontrole 51/51; verplichte repositorycontroles op release-PR-HEAD `64f7ad0913080d74b411aad740d2510c0ffd2d6e` groen, inclusief Chromium en WebKit.
- **Praktisch getest:** de eerdere runtime las echte Home Assistant-sensoren zonder dashboard. De nieuwe interface en status-API zijn nog niet in de echte HA-frontend geïnstalleerd of op TestLab getest.
- **Grenzen:** HACS installeert de aparte Node-runtime niet. De status-API is alleen bereikbaar op dezelfde pc. Er is geen aangetoonde besparing; zonder praktijk- en gasmaanddata is de kostenraming onvolledig. De agent kan geen laden starten/stoppen en schrijft niet naar Home Assistant.

---

## Energy Agent-interface en advies — 12 december 2026 · branch

- **Basis:** `main` `79bf99e43fda3c2f150048b6fdaec71ca4f31946`; branch `feature/energy-agent-intelligence` in een aparte worktree. De draaiende lokale agent is niet onderbroken.
- **Gebouwd:** Agent-tab met status, heartbeat, actuele stroomkosten, budget, adviezen, activiteiten en expliciet onderscheid tussen gesimuleerde kans en aangetoonde besparing. De runtime geeft budget- en voorwaardelijk laadadvies, bewaart voorstellen en biedt een alleen-lezen status-API op `127.0.0.1`. Laden starten/stoppen of HA-schrijfacties blijven onmogelijk.
- **Automatisch getest:** volledige Node-suites in UTC en Europe/Amsterdam, buildpariteit, syntax, mock-HA en Chromium/Edge op 320, 390, 768 en 1280 px; aantallen en commit-SHA staan in de PR.
- **Praktisch getest:** bestaande v1.43.0-runtime leest echte HA-sensoren en loopt zonder dashboard; nieuwe interface en status-API zijn nog niet in de echte HA-installatie gezet.
- **Grenzen:** status-API luistert alleen op loopback; de Agent-tab werkt op dezelfde Windows-pc, maar iPhone/tablet op andere apparaten hebben later een veilige, goedgekeurde statusroute nodig. Werkelijke besparing is nog onbekend. Kwartierprijsinvoer voor een concreet laadscenario moet expliciet geconfigureerd worden.

---

## Releasevoorbereiding v1.43.0 — 12 december 2026

- **Basis:** gemergede Energy Agent PR #100, `main` `47070d5764032d1030de1be68b47ef4482240917`.
- **Inhoud:** alleen versielabel in de HACS-kaart en release notes; zelfstandige runtime uit PR #100 blijft een apart te starten Node-proces.
- **Lokaal getest:** buildcontrole en JavaScript-syntax groen; Node 590/592 in UTC (2 overgeslagen) en 592/592 in Europe/Amsterdam.
- **Praktisch getest:** niet op echte HA of TestLab. Geen geclaimde gemeten besparing.
- **Publicatie:** na merge/tag/GitHub-release afzonderlijk controleren. Een GitHub-release installeert de runtime niet in Home Assistant.

---

## Energy Agent — 12 december 2026 · eerste zelfstandige runtime (branch)

- **Baseline:** `main` `f5cd2200319958dd6ae5481c37955c7cbaf0c3cd`; branch `feature/energy-agent-runtime`.
- **Gebouwd:** lokale read-only Node-runtime in `agent/`, persistente status/observaties/beslissingen, 15-minutenscheduler, sensorwijzigingstrigger, fout/herstelpad, kwaliteitspoort voor ontbrekende en verouderde HA-sensoren, indicatieve maandraming en optionele laadscenariovergelijking. HACS-kaart en bundel zijn ongewijzigd.
- **Automatisch getest:** zie PR of sessieverslag voor de exacte aantallen en commit-SHA.
- **Praktisch getest:** nog niet op echte HA of TestLab. Geen productie-installatie.
- **Beperking:** geen HA-add-on, geen kaartinterface, geen historische data-adapter, geen externe AI en geen apparaataansturing. Schijnbaar actieve status na een onverwachte processtop moet via heartbeatleeftijd worden geïnterpreteerd.

---

## Release v1.42.0 — 8 december 2026 · prijsmodel v1

- **Baseline:** main `d7c6679e6bd1bbffde9db6ad763eea77861bc177` (merge van PR #96, prijsmodel). Branch `claude/project-thread-agpk3o`.
- **Gebouwd:** alleen versie naar 1.42.0 (`00-foundation.js`, `02-card-shell.js`, bundel), release notes en handmatige `publish-v1420.yml`. De kaart is functioneel ongewijzigd ten opzichte van v1.41.0; de nieuwe inhoud is `tools/prijsmodel/` uit PR #96.
- **Automatisch getest (lokaal):** `build --check` PASS, `node --check` OK, Node 576/578 (UTC, 2 overgeslagen) en 578/578 (Europe/Amsterdam). Browser-suites alleen in CI/publicatieworkflow.
- **Praktisch getest:** nee.
- **Toestemming:** eigenaar 8 december 2026: "dan mag je daarnaast de voorspelling van energiehuis mergen en releasen". Publicatie via `publish-v1420.yml` met `PUBLISH_v1.42.0`.
- **Veiligheid:** geen servicecalls, opslagkeys of wijzigingen aan Alfen/loadbalancing/1×40 A.

---

## Release v1.41.0 — 6 december 2026 · kosten praktijkruimte (Energiehuis 3.8)

- **Baseline:** main `d15be8b751227b251d3a1fccb249148cb3e56ec2` (v1.40.0). Branch `claude/project-thread-ewei90`.
- **Gebouwd:** Geld › Praktijk met kosten per dag, week, maand en jaar. Motor `src/engines/practice-cost-engine.cjs`, fragment `src/legacy/22-practice-costs.js`; segment in `19-navigation-31.js`; knop op Home › Praktijkruimte (`17-live-immersive.js`, Home-hash bewust bijgewerkt).
- **Automatisch getest (lokaal):** Node 569/569 (UTC, 1 DST-test overgeslagen) en 570/570 (Europe/Amsterdam). Chromium lokaal: mobile-visual, regisseur-cockpit, battery-finance, live-cockpit-home 15/15, live-cockpit-immersive 50/51 (de ene fout, HA-laadplanning, faalt identiek op main en hangt niet samen met deze wijziging). WebKit en stroomvergelijker alleen in CI.
- **Praktisch getest:** nee; echte HA (langetermijnstatistiek van `praktijk_energie` en `prijs`) nog te controleren.
- **Toestemming:** eigenaar 6 december 2026: "mag gelijk gemerged worden en gepubliceerd". Publicatie via `publish-v1410.yml` met `PUBLISH_v1.41.0`.
- **Veiligheid:** alleen lezen; geen servicecalls, opslagkeys of wijzigingen aan Alfen/loadbalancing/1×40 A.

---

## Feature in ontwikkeling — 6 december 2026 · Prijsmodel v1 (alleen rekenen, geen release)

- **Gebouwd:** `tools/prijsmodel/` (rekenmotor, terugtest, CLI) + `tests/prijsmodel.test.cjs`. Schat 1 tot 4 dagen vooruit het prijsniveau (duurder/goedkoper dan het recente gemiddelde). De kaart en de bundel zijn ongewijzigd.
- **Automatisch getest (lokaal):** 567 Node-tests in `TZ=UTC` (1 overgeslagen, alleen Amsterdam) en `TZ=Europe/Amsterdam`; `node scripts/build.cjs --check` geslaagd; GitHub-checks op PR #96 groen. Eenheidstests met **nepdata**; de terugtest is daarnaast op echte openbare data gedraaid (6 december, lokaal): fout 16,4% tot 18,4% tegen 23,0% tot 24,4% voor het recente gemiddelde, een bovengrens omdat gemeten weer is gebruikt.
- **Niet gedaan:** geen terugtest met gearchiveerde weersvoorspellingen, geen vergelijking met Zonneplan, geen Home Assistant-koppeling.
- **Gepubliceerd:** nee.

---
## Feature in ontwikkeling — 26 november 2026 · Energiehuis 3.1 navigatie (fase 1 en 2, geen release)

- **Baseline:** main na v1.33.1. Branch `feature/energiehuis-3-1-navigatie-20261126`.
- **Gebouwd:** `src/legacy/19-navigation-31.js`. Vijf tabs (Home, Energie, Auto, Geld, Meer) met een segmentbalk; het Inzicht-uitklapmenu is vervangen. Bestaande pagina's renderen ongewijzigd en worden per segment gefilterd (alleen presentatie). Lange secties staan in uitklappers. Meetcontrole staat nu onder Meer, de Home-detailpagina's onder Meer › Home-details.
- **Automatisch getest (lokaal):** 512/512 Node-tests in UTC en Europe/Amsterdam (nieuw: 6 navigatietests). Browser-suites lokaal in Chromium: mobile-visual, regisseur-cockpit, battery-finance, charging-suggestions, personal-battery-comparison, live-cockpit-home (15/15) en live-cockpit-immersive (51/51). stroomvergelijker en WebKit draaien alleen in CI.
- **Aangepaste tests:** navigatie-aanname (vijf tabs in plaats van vier plus menu) in mobile-visual, live-cockpit-home en live-cockpit-immersive; legacy-pagina-tests zetten `_ehNvOff` zodat ze de volledige pagina blijven zien.
- **Praktisch getest:** nee, nog niet in een echte Home Assistant of op een iPhone.
- **Veiligheid:** geen nieuwe servicecalls, opslag of HA-schrijfacties. Home (16-live-cockpit, 17-live-immersive) ongewijzigd ten opzichte van v1.33.1.

---

## Feature in ontwikkeling — 26 november 2026 · Energiehuis 3.0 Balans (geen release)

- **Baseline:** main `eaa76eb5cbafe3b3981b791ff00b72a65ee3052d` (v1.32.0, PR #71). Branch `feature/energiehuis-3-balans-20261126`.
- **Gebouwd:** nieuwe pagina Inzicht → Balans (alleen lezen) met zuivere engine `src/engines/balance-engine.cjs` (vermogensbalans met kwaliteitsmodel, kWh uit tellers, kostenlagen A/B/C met saldering per datum, meetcontrole) en `src/legacy/18-balance-page.js`. Kleine wijzigingen in `02-card-shell.js` (view `balance`) en `16-regisseur-cockpit.js` (menu-item); beginpagina-lagen `16-live-cockpit.js` en `17-live-immersive.js` byte-identiek aan main.
- **Automatisch getest (lokaal, niet in CI):** 503/503 Node-tests in `TZ=UTC` en `TZ=Europe/Amsterdam` (nieuw: 38 engine- en 26 pagina-tests inclusief de acht scenario's uit de review). `node scripts/build.cjs --check` en `node --check energiehuis-card.js` geslaagd. Vier bestaande structuurtests zijn doelbewust aangepast voor de nieuwe fragmentvolgorde en het extra engine-bestand.
- **Handmatig gecontroleerd:** de bundel in een echte Chrome met nagebootste HA-data (telefoon 390 px en desktop 1100 px): Balans rendert zonder consolefouten, Home is pixel-identiek aan v1.32.0, doorklikken via Inzicht → Balans en periodewissel werken.
- **Niet uitgevoerd:** de Playwright-suites onder `tests/browser/` (Chromium en WebKit; geen browser-downloads in deze sessie), CI-checks en GitHub-API (token ongeldig).
- **Praktisch getest:** nee. Echte Home Assistant, iPhone, P1-teken, AC/DC van de GoodWe, meetlocatie van de praktijkmeter en beschikbaarheid van langetermijnstatistiek zijn niet gecontroleerd. De Meetcontrole in de pagina helpt dit met eigen data te doen.
- **Gepubliceerd:** nee. Geen versieverhoging in deze PR (aparte release-PR volgens AGENTS.md §6).
- **Veiligheid:** geen nieuwe servicecalls, opslagkeys of HA-schrijfacties; Alfen, loadbalancing en 1×40 A ongewijzigd.

---

## Releasekandidaat v1.32.0 · 21 november 2026 · Batterij-dagadvies

Historische net- en zonnelading, ontladen tijdens piekuren en dagelijks financieel saldo op basis van P1 en uurprijzen. Praktijktest in Home Assistant staat open.

## Releasekandidaat — 17 november 2026 · v1.31.0 Woonkamerthermostaat

- **Gebouwd:** feature PR #67 naar main gemerged op `82a18cb9e83444548ccafd23ef2773fb9b6bd428` (geteste HEAD `edf16bb6a7f296a1152f8dfa095deaeca18e83ca`). Optionele woonkamerthermostaat in de bestaande immersive Huis-tegel en een handmatige +/− bediening via de Huis-detailpagina.
- **Versievoorbereiding:** aparte branch `release/energiehuis-v1.31.0-woonkamerthermostaat` met versie in bron/bundel, release-notes, release-gate en uitsluitend handmatige `publish-v1310.yml`. Geen automatische publicatie bij merge.
- **Automatisch getest:** feature 5/5 GitHub-checks groen, met een succesvol herstartte WebKit-suite. Releasebranch-CI en latere publicatieworkflow moeten elk hun eigen tests uitvoeren en gerapporteerd worden.
- **Praktisch getest:** nee; echte Home Assistant, iPhone en feitelijke reactie van de OpenTherm-thermostaat/klokprogramma nog te controleren.
- **Gepubliceerd:** nee; laatste bevestigde GitHub-release is `v1.30.0`.
- **Veiligheid:** automatische verwarmingsregeling ontbreekt; de klimaatservicecall gebeurt uitsluitend na een bewuste knopdruk, met HA-setpointgrenzen; geen wijziging aan Alfen, Active Load Balancing, 1×40 A, energieformules, opslag of bestaande sensoren.
- **Toestemming:** eigenaar heeft 17 november akkoord gegeven voor merge en release **mits tests slagen**; publiceren uitsluitend handmatig vanaf `main` met `PUBLISH_v1.31.0`.
- **Na release:** HACS updaten en aan bestaande Lovelace-config toevoegen: `thermostaat: climate.wgw_ot_on_off`. Geen overige YAML verwijderen.

---


## Feature in ontwikkeling — 17 november 2026 · woonkamerthermostaat (geen release)

- **Baseline:** main `8435ac6722e4ef9bc205705c49eadf2a1453fb0f`, laatst bevestigde release v1.30.0.
- **Gebouwd:** optionele thermostaatwaarden op Huis-tegel en handmatige setpointbediening op Huis-detail. Branch `feature/woonkamerthermostaat-live-cockpit-20261117`, draft-PR.
- **Automatisch getest:** Node-test en Chromium/WebKit-browseracceptatie toegevoegd; CI-resultaat nog controleren.
- **Praktisch getest:** nee; echte Home Assistant met `climate.wgw_ot_on_off`, iPhone, toegankelijkheid en thermostaatreactie nog te valideren.
- **Gepubliceerd:** nee; geen merge, tag of HACS-update.
- **Veiligheid:** geen automatische HVAC-sturing; uitsluitend klik op ± kan `climate.set_temperature` aanroepen, begrensd door HA-attributen. Alfen, load balancing, opslag, kostenformules en klokprogramma ongewijzigd.

---


## Releasekandidaat — 14 november 2026 · v1.30.0

- **Gebouwd:** Praktijkruimte-submeter, maandkostenindicatie en daggrafiek uit PR #65. Feature-HEAD `e70dea3efe5d82f30f19111c638c71c1977b4d48`; main-featuremerge `76b7cd3d78f41c24d623d756009ee21493965779`.
- **Automatisch getest:** vier CI-workflows op feature-HEAD geslaagd, inclusief Node UTC/Amsterdam en Chromium/WebKit. Release-HEAD nog opnieuw controleren.
- **Praktisch getest:** nee; echte HA/iPhone en prijsdekking nog te controleren.
- **Gepubliceerd:** nog niet; laatste bevestigde GitHub-release is v1.29.0. v1.30.0 pas na gescheiden release-PR, groene CI en handmatige workflow.
- **Veiligheid:** Huis/GoodWe/P1/Alfen niet gewijzigd; praktijkenergie niet dubbel bijgeteld. Geen extra servicecalls.
- **Toestemming:** op 14 november heeft de eigenaar expliciet opdracht gegeven te testen, mergen en releasen.
- **Na publicatie:** voeg `praktijk` en `praktijk_energie` aan de Lovelace-configuratie toe.

---

## Actuele status — 12 november 2026

- Geïntegreerde features: PR #58–#61 via PR #61, mergecommit `3af12c943c16db7e51ca6fdffe82aa356d4aa709`.
- Releasevoorbereiding: PR #62, HEAD `03bbf9495db1e4611bca5f3a2d5f6f24646ef262`, main-mergecommit `f97c8f03b66b8427e3ed784109e194f2f151a6ea`.
- Gebouwd: ja, standaard HACS-bundel met interne versie en kaartkiezernaam v1.29.0. Geen preview/testregistratie opgenomen in productie.
- Automatisch getest: release-inhoud lokaal 420/420 Node-tests in UTC en Europe/Amsterdam; alle vijf CI-jobs op release-HEAD groen, inclusief de bestaande browserregressies, immersive Chromium/WebKit en screenshotcontrole. De handmatige publicatierun heeft dezelfde main-mergecommit opnieuw volledig gevalideerd, inclusief Chromium/WebKit, vóór tag/release. In de aparte automatische main-run werd bij één WebKit-lifecyclecontrole de pagina/browser gesloten (47/48); dezelfde volledige suite slaagde in de release-PR en publicatierun. Alleen de mislukte main-browserjob is opnieuw gestart, zonder codewijzigingen; zie [de run](https://github.com/eelbrethouwer-jpg/energiehuis_card/actions/runs/43303747268).
- Praktisch getest: eigenaar beoordeelde de code-equivalente testvariant positief in eigen HA/iPhone en meldde dat het flikkeren verdwenen lijkt. Geen volledige fysieke acceptatie geclaimd; model/iOS/VoiceOver en niet-observeerbare laadpauzes zijn niet volledig vastgelegd.
- Gepubliceerd: ja: [v1.29.0](https://github.com/eelbrethouwer-jpg/energiehuis_card/releases/tag/v1.29.0), gepubliceerd op 12 november 2026 om 21:54 CET. Tag verwijst naar `f97c8f03b66b8427e3ed784109e194f2f151a6ea`. De [handmatige publicatierun](https://github.com/eelbrethouwer-jpg/energiehuis_card/actions/runs/43303763456) is volledig geslaagd, inclusief validate en publish.
- Toestemming: eigenaar heeft expliciet gevraagd de wijziging live te zetten; merge en release zijn binnen die opdracht uitgevoerd.
- Nieuwe weergave: landscape Home, stabiele meetupdates, conservatieve sessietotalen, morgenprijzen en optionele alleen-lezen HA-laadplanning volgens de aangeleverde ApexCharts-YAML.
- Geen nieuwe HA-servicecalls, opslagkeys, entiteitsmigraties of wijzigingen aan Alfen-bediening, 1×40 A en Active Load Balancing.

Na HACS-update: normale resource en `type: custom:energiehuis-card` gebruiken. Bestaande sensoren en beveiligde Media Source-afbeelding behouden. Optioneel `live_cockpit_immersive: true`, `live_cockpit_planning: true` en expliciete `kwartier_forecast` uit de eigen installatie. Planning is geen bevestiging van daadwerkelijk laden. Bij schaarse historie kan de sessie niet beschikbaar blijven. De aparte `/local/eh-pr59.js` en `custom:energiehuis-card-pr59-test` zijn uitsluitend testvarianten. Terugval via HACS v1.28.0 of de immersive-optie uitzetten.

---

## Historische status — 10 november 2026

Deze status verwijst naar de geverifieerde **featuremerge** `main` `86c92ceb2ea619466f107d13c2fe630af4373709` (PR #56) en de gepubliceerde release v1.27.0. De afzonderlijke v1.28-release-PR moet zijn eigen CI nog doorlopen.

| Onderdeel | Status |
|---|---|
| Feature op main | **PR #56 gemerged**: Immersive Live Cockpit Home, mergecommit `86c92ceb2ea619466f107d13c2fe630af4373709`. |
| Eigenaar / visuele acceptatie | Visuele acceptatie bevestigd op code-HEAD `457876c11fa9684a36eedaf73cf24e626a58b380`. Toestemming voor merge en release afzonderlijk gegeven op 10 november 2026, vastgelegd in PR-comment #56. |
| Gebouwd | Immersive Home achter `live_cockpit_immersive: true` (alleen met `live_cockpit: true`), zes klikroutes, portretcompositie, neutrale Net-presentatie, eigen detailpagina's. Bestaande functies/entiteiten/bediening behouden. |
| Automatisch getest | PR #56 definitieve HEAD `96e05f12abd3ce5d80222bda14d9feeb0efc4726`: **5/5 GitHub checks groen** (Node, frontend twee TZ, Chromium/WebKit, validate). Release-HEAD v1.28.0 opnieuw testen. |
| Laatste gepubliceerde versie | **v1.27.0** (GitHub-release 10 november 2026). De nieuwe v1.28.0 is **nog niet gepubliceerd**, ook als de releasecode op een branch staat. |
| Versievoorbereiding | Aparte branch `release/energiehuis-v1.28.0-immersive`; EH_VERSION, Lovelace-catalogus, gegenereerde bundel, release notes en handmatige workflow `publish-v1280.yml`. |
| Praktisch getest | De bestaande v1.27.0 Live Cockpit werkte zichtbaar in de eigen HA/iPhone. **Nieuwe Immersive Home v1.28.0 nog NIET fysiek getest** (safe-area, VoiceOver, reële meetketen/Alfen en Media Source). |
| Veiligheid | Nieuwe cockpit alleen lezen. Geen nieuwe HA-servicecalls, wijziging van opslag, laadbediening, entiteiten, 1×40 A of Active Load Balancing. |

**AGENTS.md §7:** gebouwd = **ja (main)**; automatisch getest = **ja voor de feature-HEAD**; praktisch getest = **nee voor v1.28.0**; gepubliceerd = **nee voor v1.28.0**.

**Vervolg:** Release-PR valideren en na groen CI mergen. De v1.28.0-publicatie blijft een afzonderlijke `workflow_dispatch` op `main` met code `PUBLISH_v1.28.0` en volledige tests. Geen automatische release op merge. Praktische Home Assistant-test daarna met `live_cockpit_immersive: true`; bij problemen direct uitzetten en terug naar v1.27.0-Home.

---

## Historische statusinformatie (niet actueel)

> De onderstaande blokken zijn **historische momentopnamen** en beschrijven niet de huidige status. Gebruik voor de actuele status uitsluitend het blok hierboven en GitHub.

> **29 oktober 2026 — v1.13.0-rc.2:** na merge van PR #19 gebouwd op main `3c0d653aa756e3457faa3527fd5c7e7588298fec`. Branch `feature/aanbiederstarieven`: aparte aanbiederslijst, bron-/controledatum en conceptbevestiging, prijscomponenten, dynamische teruglevercorrectie en maandkosten. 108 tests + lokale Chromium-test met fictieve tarieven groen. Live raw-GitHub-fetch + browsertoegang en schema met 42 aanbiedingen in GitHub CI geslaagd; HACS en regressies groen. [Draft-PR #20](https://github.com/eelbrethouwer-jpg/energiehuis_card/pull/20). Geen EnergyZero-marktprijsintegratie; eigen kale beursprijssensor vereist voor dynamische lijstcontracten. HA/iPhone-praktijkacceptatie open. Zie [RC2-notes](RELEASE_NOTES_v1.13.0_RC2.md). Geen release of installatie uitgevoerd.

> **29 oktober 2026 — v1.13.0-rc.1:** afzonderlijke stroomvergelijker gebouwd op actuele main `3596cf4a047559d5cece01f1b71ba901799b13f0` (codeversie 1.12.1). Branch `feature/stroomvergelijker`, [draft-PR #19](https://github.com/eelbrethouwer-jpg/energiehuis_card/pull/19). Bestaande Vattenfall-grafieken behouden. 94 lokale tests en Chromium-browsercontrole op 320/390/768/1280 px geslaagd; praktijkacceptatie HA/iPhone open. Contracten lokaal, JSON-export/import; alleen indicatieve stroomkosten. Geen release/merge/installatie uitgevoerd. Zie [release notes](RELEASE_NOTES_v1.13.0_RC.md). Oudere statusregels hieronder zijn historische momentopnamen.

> **v1.12.0 RC / 25 oktober 2026:** [PR #17](https://github.com/eelbrethouwer-jpg/energiehuis_card/pull/17) voegt drie onafhankelijke batterijsimulatieprofielen 5/10/15 kWh toe met eigen SOC, bruikbare capaciteit, laad-/ontlaadvermogen en inzicht in gemiste PV door volle batterij of laadlimiet. De bestaande vaste 10-kWh-Home Assistant-sensoren en Alfen-besturing blijven onaangetast. Nog niet gepubliceerd in HACS; CI en praktijkcontrole vereisen bevestiging. Zie [release notes](RELEASE_NOTES_v1.12.0_RC.md) en [datavalidatie](BATTERY_PROFILES_V112.md).

> **Status 25 oktober 2026:** [PR #15](https://github.com/eelbrethouwer-jpg/energiehuis_card/pull/15) met Batterij Simulator 3.0 is samengevoegd met `main`. Release-tag `v1.11.0` is nog niet gepubliceerd. De recentste tag is `v1.10.1` (de bijbehorende releasebeschrijving noemt verwarrend v1.11.0). Een aparte versiecorrectie maakt de interne codeversie en de Lovelace-kaartnaam `1.11.0`, zonder laadbediening te activeren. Batterijsimulatie blijft hypothetisch; Home Assistant-/iPhone-praktijkvalidatie vereist. Zie [release notes](RELEASE_NOTES_v1.11.0_RC.md) en [datacontrole](BATTERY_SIMULATOR_3_DATA.md).

> **Momentopname:** 24 oktober 2026. Bij een volgende chat opnieuw actuele GitHub main, releases, PR's en CI controleren. HACS-installatiestatus en iPhone-weergave zijn niet uit GitHub af te leiden.

### Gecontroleerde productiestatus
- **Repository:** [eelbrethouwer-jpg/energiehuis_card](https://github.com/eelbrethouwer-jpg/energiehuis_card), standaardbranch `main`.
- **Laatste gepubliceerde release:** [V1.8.2 — batterijcapaciteitskeuze hersteld](https://github.com/eelbrethouwer-jpg/energiehuis_card/releases/tag/V1.8.2), 24 oktober 2026.
- **Main-commit bij start v1.9:** `a5f0dcd1d815403140ae67a29cd1ea938d8933ab`.
- **PR #11:** samengevoegd op 24 oktober 2026. Keuzeknoppen 5/10/15 kWh zitten in main.
- **HACS daadwerkelijk bijgewerkt / gebruikersacceptatie van v1.8.2:** gebruiker meldt dat publicatie is gedaan; werking op iPhone / HA is niet onafhankelijk geverifieerd.

### In ontwikkeling
- **v1.9.0-rc.1**, branch `feature/v1.9.0-mobile-app-experience`.
- **Draft-PR:** [#12 – Mobile App Experience](https://github.com/eelbrethouwer-jpg/energiehuis_card/pull/12).
- **Nieuwe code:** mobiele werkbalk, compacte/ruime bediening, responsieve dichtheid, conservatieve offlinewaarschuwing, zichtbaarheidsgestuurde vaste bottomnav met sticky fallback.
- **Nieuwe tests:** `tests/v19.test.cjs`; bestaande v1.7 en v1.8 tests behouden.
- **Documenten:** [release notes](RELEASE_NOTES_v1.9.0_RC1.md) en [standalone PWA verkenning](PWA_SPIKE_v1.9.0.md).
- **CI / handmatige teststatus:** automatische GitHub-controles gestart; uiteindelijke uitkomst en mobiele praktijkwerking nog verifiëren.
- **V1.9.0 NIET gereleased, nog niet geïnstalleerd in HACS.**

### Architectuurbesluit
1. Bestaande HACS/Lovelace-kaart blijft werken en ontvangt zijn `hass`-context van Home Assistant.
2. Alleen frontendwijzigingen in v1.9 RC; geen nieuwe Home Assistant-entiteiten, Alfen/Cupra-commando's of wijziging aan load balancing.
3. Zelfstandige PWA is **nog geen werkend product**. Pas bouwen na aparte test van HTTPS, same-origin routing, Home Assistant-authenticatie, scopes en beperkte caching.
4. Geen tokens of meetgeschiedenis in browseropslag; alleen compacte/ruime UI-voorkeur.
5. `mobile_fixed_navigation: false` kan vaste navigatie uitschakelen bij meerdere dashboardkaarten.

### Acceptatiecriteria vóór release
- CI volledig groen; code op PR diff inspecteren.
- Op iPhone Safari en HA Companion: overzicht, Cupra, slim laden, batterij, kosten, meer, grafiekinteractie, scrollen en compact/ruim.
- Android Chrome, kleine telefoonbreedtes en safe-area.
- Scroll op dashboard met meerdere kaarten; floating-nav verschijnt niet buiten de kaart en overlapt geen bediening.
- Offline/online indicator zonder ongefundeerde liveclaims.
- 5/10/15 kWh-capaciteitselectie blijft bruikbaar.
- Nogmaals controleren: echte sensordata versus simulaties, Zonneplan-contractstart 1 nov 2026 en het persoonlijke budgetdoel.

### Eerstvolgende stap
PR #12 CI nakijken en eventuele regressies herstellen. Daarna praktijkacceptatie op mobiele apparaten. Pas bij groen resultaat en expliciete releasekeuze PR mergen en definitieve `v1.9.0` releasen.

### Werkafspraak
Eén chat per release/bugfix; nieuwe chat start met dit bestand en actuele GitHub-controle. Maak onderscheid tussen **gebouwd**, **automatisch getest**, **praktisch getest** en **gepubliceerd**.
