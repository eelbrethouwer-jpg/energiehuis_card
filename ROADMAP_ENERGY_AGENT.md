# Energiehuis Energy Agent — uitgangssituatie en roadmap

## Inventarisatie 12 december 2026

Bron van waarheid bij start: `main` `f5cd2200319958dd6ae5481c37955c7cbaf0c3cd`, release `v1.42.0`. HACS levert één gegenereerde `energiehuis-card.js` uit `src/legacy` plus CommonJS engines. De vijf tabs, Balans, kwartierprijzen, contractvergelijker, batterijmodellen, praktijkkosten, Cupra-inzichten en optionele laadbediening bestaan al. De laatste bediening staat standaard uit. De kaart bevat geen permanente backend en haar lokale opslag kan niet dienen als agentgeheugen. Het prijsmodel in `tools/prijsmodel/` draait nog los van HA. Open PR’s bij start: #24, #64, #86, #87, #94, #95, #99; deze blijven buiten deze taak. De praktijk-, water- en Daikin-entiteiten zijn niet vastgesteld en worden niet verzonnen.

## Technische keuze

Eerste stap: een kleine lokale Node-service onder `agent/` met alleen `GET /api/states`, een enkele scheduler, sensorwijziging als trigger en atomair lokaal JSON-geheugen. Hij draait zonder geopende kaart. Een Home Assistant app/add-on is een geschikte latere verpakking, maar vergt een installatiepad en de nodige HA-testomgeving. Een zelfstandige lokale service kan nu direct worden getest. Een generieke agent-runtime met plug-ins zou op dit stadium meer complexiteit dan waarde toevoegen. De runtime heeft geen actuator en geen betaalde provider. HomeHub is niet nodig voor functioneren.

## Volgende stappen

1. Verifieer in TestLab en daarna in de eigen HA welke entiteiten, eenheden, tijdstempels en recorder-statistieken beschikbaar zijn. Stel praktijk, water, gasbedrag en eventuele Daikin-data expliciet in.
2. Voeg een historische bronadapter toe voor uurlijkse energie- en prijsdata; hergebruik de bestaande balans- en kwartiermotoren waar hun contract past. Kalibreer voorspellingen op werkelijke uitkomsten.
3. Verpak de service als HA app/add-on of ondersteunde server-integratie. Test procesherstart, tokenrechten, lokale opslag en bereikbaarheid op een iPhone.
4. Status-API op loopback en het tabblad **Agent** zijn als eerste alleen-lezen interface gebouwd. De kaart toont “niet verbonden” zonder verse backend-heartbeat. Een veilige statusroute via HA voor iPhone/tablet en een praktijktest blijven nodig.
5. Voeg een configureerbare read-only AI-providerinterface toe met lokale en mock-modus. Externe providers blijven uit totdat kosten en datadeling afzonderlijk zijn goedgekeurd.
6. Ontwerp desgewenst een apart uitvoeringspad voor laadpaal, apparaten en HA-schrijfrechten. Vereis expliciete toestemming, verlopen goedkeuring, idempotentie, veiligheidscontrole en TestLab-validatie. Geen automatische activering vanuit een opgeslagen beslissing.

## Toekomstig HomeHub Agent Center

Een gemeenschappelijk interfacecontract kan `agentId`, `version`, `capabilities`, `status`, `heartbeatAt`, `tasks`, `memorySummary`, `approvals`, `activities`, `costs` en `permissions` bevatten. Elke activiteit draagt een tijdstempel, bronkwaliteit en trace-ID. Goedkeuringen dragen een voorstel-ID, risicoklasse, geldigheid en beslissing; de agent zelf bepaalt geen bevoegdheden. Latere deelnemers: Energy Agent, TestLab Quality Agent, BBQ Pitmaster Agent, Douglas Bouw Agent, Family Planner Agent en Innovation Agent. HomeHub blijft in deze opdracht ongewijzigd.
