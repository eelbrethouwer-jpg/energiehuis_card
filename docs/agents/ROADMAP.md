# Agentroadmap 2027

**Stand 13-12-2026:** eerst de herreview van de herstelronde (Energy 0.2.1, Product 0.1.1, Quality 0.2.0, Pitmaster 0.1.1). Geen nieuwe agents tot die is afgerond.

Volgorde: Energy → Product → Quality → Pitmaster → Innovation → Family → Engineering → Construction → Orchestrator.
Gecontroleerd op 13-12-2026 tegen de standaardbranch van: `energiehuis_card`, `bbq_planner_card`, `Douglas-designer`, `ai-ideeenradar` (publiek), `Familie-Planner`, `HomeHub` (privé). Geen repository gevonden voor TestLab, Bouw Designer of een aparte roadmap-app.

Voor alle agents: privacy = gegevens blijven lokaal/in de eigen repository, geen geheimen in geheugen of logs; altijd goedkeuringsplichtig = de lijst in [PERMISSIONS.md](PERMISSIONS.md).

## 1. Energy Agent (niveau 3) — in ontwikkeling
- **Architectuur/databronnen:** zie [ARCHITECTURE.md](ARCHITECTURE.md); HA-toestanden en recorder.
- **Bestaand:** 0.2.0 op branch: analyse, planning 30/40 kWh, patronen, maanddoel, evaluatie, beoordeelcentrum.
- **Waarde:** tijdig laad- en verbruiksadvies, bewaking van het maanddoel.
- **Achtergrond/triggers:** 15 min; wijziging net/zon/laadpaal/prijs.
- **Geheugen:** voorstellen, beoordelingen, uitkomsten, 90 dagen uren. **Tools:** `ha.states`, `ha.history`, `memory.save`, `advice.propose`.
- **Toegestaan:** lezen en adviseren. **Goedkeuring:** elke aansturing (niet gebouwd).
- **Acceptatie:** 7 dagen op de echte HA zonder handmatige herstart; geen advies op ontbrekende data; laadplan controleerbaar tegen werkelijke prijzen.
- **Tests:** `tests/energy-agent*.test.cjs`, `tests/browser/agent-*.cjs`, nagebootste HA.
- **KPI's:** % tijd healthy; prognosefout per maand; % gevolgde plannen; geschat verschil per sessie.
- **Afhankelijk:** echte entiteiten (praktijk, gas), laadvermogen, terugleverwaarde.
- **Releases:** 0.2 (nu) · 0.3 praktijkvalidatie + gas/praktijk · 0.4 thermisch advies alleen-lezen (`ROADMAP_ENERGY_AGENT.md`) · 0.5 melding via HA (vraagt schrijfrecht: apart akkoord).

## 2. Product Agent (niveau 4)
- **Architectuur/databronnen:** nieuw klein Node-proces; GitHub-issues, PR's, releases, `PROJECT_STATUS.md`/`ROADMAP.md` van de repositories.
- **Bestaand:** losse statusdocumenten en roadmaps per repository; geen gezamenlijke app.
- **Waarde:** één actuele prioriteitenlijst, signaleert verouderde status en open PR's.
- **Achtergrond/triggers:** dagelijks; handmatig; na release.
- **Geheugen:** backlog, scores, eerdere prioriteiten. **Tools:** GitHub lezen, rapport schrijven, concept-issue.
- **Toegestaan:** lezen, rapporteren, eigen documentatiebranch. **Goedkeuring:** publiek plaatsen, sluiten van issues/PR's, roadmap wijzigen op `main`.
- **Privacy:** privé-repositorygegevens niet in publieke rapporten. **Token:** alleen-lezen, apart.
- **Acceptatie:** rapport noemt per repository HEAD, open PR's en eerstvolgende stap, zonder fouten in steekproef.
- **Tests:** vaste API-fixtures; offline; dubbele run. **KPI's:** leeftijd oudste open PR; % actuele statusblokken.
- **Releases:** 0.1 alleen-lezen weekrapport (gebouwd, `agent/product/`) · 0.2 scoring en privérepositories met alleen-lezen token · 0.3 concept-issues.

## 3. Quality Agent (niveau 4)
- **Architectuur/databronnen:** testcommando's per repository, testuitslagen, commit-SHA's. TestLab-werk staat op `feature/testlab-*` in HomeHub en is van Codex: niet aanraken.
- **Bestaand:** uitgebreide testsets per app; TestLab in aanbouw (beschikbaarheid niet geverifieerd).
- **Waarde:** bewijs per exacte commit, regressies en wisselvallige tests zichtbaar.
- **Achtergrond/triggers:** nieuwe commit op open PR; nachtelijk.
- **Geheugen:** uitslagen per SHA, flaky-historie. **Tools:** checkout in wegwerpmap, tests draaien, rapport.
- **Toegestaan:** draaien en rapporteren in isolatie. **Goedkeuring:** code op productiehost uitvoeren, netwerktoegang uitbreiden, merges.
- **Privacy/beveiliging:** repositorycode is niet vertrouwd: geen tokens in de testomgeving.
- **Acceptatie:** zelfde commit geeft zelfde oordeel; "niet uitgevoerd" nooit als geslaagd.
- **Tests:** bewust falende en wisselvallige voorbeeldsuite. **KPI's:** doorlooptijd, flaky-ratio, ontsnapte regressies.
- **Releases:** 0.1 lokale runner + bewijsbestand (gebouwd, `agent/quality/`) · 0.2 open PR's volgen en browsersuites · 0.3 TestLab-adapter na overleg met Codex.

## 4. Pitmaster Agent (niveau 4)
- **Architectuur:** HACS-kaart plus zelfstandige HTML; rekenkern in `engine/*.mjs`.
- **Databronnen:** MEATER via HA, bereidingsplan, beoordelingen. **Bestaand:** terugrekenen, ETA, bijsturing, historie, synchronisatie.
- **Waarde:** bewaakt de serveertijd zonder open scherm en leert van beoordelingen.
- **Achtergrond/triggers:** alleen tijdens actieve sessie; MEATER-wijziging; ETA-afwijking.
- **Geheugen:** sessies, afwijking voorspeld/werkelijk. **Tools:** HA lezen, `engine/eta`, advies.
- **Toegestaan:** adviseren, eigen parameters kalibreren binnen vaste grenzen. **Goedkeuring:** meldingen via HA, recepten wijzigen. Geen apparaatsturing; geen voedselveiligheidsoordeel.
- **Privacy:** sessiedata lokaal. **Acceptatie:** ETA-fout gemeten tegen minstens 5 bereidingen; verouderde MEATER-waarde geeft geen advies.
- **Tests:** bestaande fixtures, sensor-uitval, herstart midden in sessie. **KPI's:** serveertijdafwijking in minuten.
- **Releases:** 0.1 sessiewachter alleen-lezen · 0.2 leren van beoordelingen.

## 5. Innovation Agent (niveau 4) — uitgewerkt in [voorbereiding/INNOVATION_AGENT.md](voorbereiding/INNOVATION_AGENT.md)
- **Architectuur:** Python-pijplijn met geplande publicatie en statische site.
- **Databronnen:** GitHub, releases, HACS, Hacker News, Hugging Face, arXiv, RSS (allowlist). **Bestaand:** score met uitleg, ontdubbeling, backlog in de browser.
- **Waarde:** koppelt ontdekkingen aan concrete knelpunten uit de andere agents.
- **Achtergrond/triggers:** bestaande dagelijkse run; wekelijkse selectie.
- **Geheugen:** beoordeelde ideeën. **Tools:** feed lezen, voorstel opstellen.
- **Toegestaan:** analyseren en voorstellen. **Goedkeuring:** code of afhankelijkheden overnemen, issues plaatsen.
- **Privacy/beveiliging:** bronteksten zijn onvertrouwde gegevens, nooit instructies; persoonlijke voorkeuren blijven lokaal.
- **Acceptatie:** elk voorstel heeft bron, licentie en doelproject. **Tests:** bestaande pijplijntests plus instructie-injectiefixtures.
- **KPI's:** % voorstellen dat in de roadmap komt. **Releases:** 0.1 weekselectie · 0.2 overdracht naar Product Agent.

## 6. Family Agent (niveau 3) — uitgewerkt in [voorbereiding/FAMILY_AGENT.md](voorbereiding/FAMILY_AGENT.md)
- **Architectuur:** zelfgehoste webapp met eigen database. **Databronnen:** agenda, taken, boodschappen, maaltijden.
- **Bestaand:** regelgebaseerde assistent, automatiseringen, back-up. **Waarde:** conflicten en vergeten voorbereidingen vroeg signaleren.
- **Achtergrond/triggers:** ochtend en avond; agendawijziging. **Geheugen:** minimaal; geen inhoud van afspraken buiten de app.
- **Tools:** app-API lezen, voorstel. **Toegestaan:** signaleren. **Goedkeuring:** agenda, taken of berichten wijzigen/versturen.
- **Privacy:** gegevens van kinderen: geen export, geen externe AI, niet in Git of logs.
- **Acceptatie:** voorstellen zijn herleidbaar en met één tik af te wijzen. **Tests:** fictieve demodata, tijdzones, herhalingen.
- **KPI's:** % nuttig bevonden. **Releases:** 0.1 dagsignalering · 0.2 voorstellen met goedkeuring.

## 7. Engineering Agent — Douglas Designer (niveau 3) — zie [voorbereiding/OVERIGE_AGENTS.md](voorbereiding/OVERIGE_AGENTS.md)
- **Architectuur:** statische PWA, opslag in de browser. **Databronnen:** geëxporteerd project (maten, materialen).
- **Bestaand:** 2D/3D, zaaglijst, STEP-export. **Waarde:** controle op maakbaarheid, overspanning, zaagverlies.
- **Achtergrond:** niet nodig; op verzoek of bij export (browseropslag is niet op de achtergrond bereikbaar).
- **Geheugen:** eerdere controles per project. **Tools:** project lezen, regels toetsen.
- **Toegestaan:** rapporteren. **Goedkeuring:** ontwerp wijzigen. Geen constructieve garantie.
- **Privacy:** projecten en foto's blijven lokaal. **Acceptatie:** bekende fouten in testontwerpen worden gevonden zonder valse zekerheid.
- **Tests:** vaste ontwerpen. **KPI's:** gevonden fouten vóór zagen. **Releases:** 0.1 regelcontrole · 0.2 zaagoptimalisatie.

## 8. Construction Agent — Bouw Designer (niveau 3)
- **Stand:** geen repository of app gevonden. Architectuur, data en acceptatie worden niet verzonnen.
- **Openstaande vraag:** is Bouw Designer een nieuwe app, of een onderdeel van Douglas Designer? Tot dan geblokkeerd; deelt waarschijnlijk de regelmotor van agent 7.

## 9. Orchestrator Agent — HomeHub (niveau 3) — on hold
- **Architectuur:** lokaal portaal met eigen kern (privé-repository). **Databronnen:** later alleen de status-contracten van de agents.
- **Waarde:** één overzicht van status, voorstellen en goedkeuringen. **Geen** afhankelijkheid: elke agent werkt zonder.
- **Contract:** `agent`, `health`, `advice` (met `review`), `permissions`, `activities` zoals `GET /status` nu levert, aangevuld met `agentId` en `version`.
- **Triggers/geheugen/tools:** periodiek status lezen; alleen samenvattingen; GET op agents.
- **Toegestaan:** tonen. **Goedkeuring:** doorsturen van beoordelingen, elke wijziging aan de draaiende omgeving.
- **Beveiliging:** nieuwe koppelingen en toegang vragen apart akkoord.
- **Acceptatie/tests:** uitval van een agent is zichtbaar en blokkeert niets; nagebootste statusbronnen. **KPI:** verouderde status zichtbaar binnen 5 minuten.
- **Releases:** pas na vrijgave van HomeHub.
