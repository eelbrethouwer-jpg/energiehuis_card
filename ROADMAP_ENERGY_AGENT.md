# Energiehuis Energy Agent — uitgangssituatie en roadmap

## Inventarisatie 12 december 2026

Bron van waarheid bij start: `main` `f5cd2200319958dd6ae5481c37955c7cbaf0c3cd`, release `v1.42.0`. HACS levert één gegenereerde `energiehuis-card.js` uit `src/legacy` plus CommonJS engines. De vijf tabs, Balans, kwartierprijzen, contractvergelijker, batterijmodellen, praktijkkosten, Cupra-inzichten en optionele laadbediening bestaan al. De laatste bediening staat standaard uit. De kaart bevat geen permanente backend en haar lokale opslag kan niet dienen als agentgeheugen. Het prijsmodel in `tools/prijsmodel/` draait nog los van HA. Open PR’s bij start: #24, #64, #86, #87, #94, #95, #99; deze blijven buiten deze taak. De praktijk-, water- en Daikin-entiteiten zijn niet vastgesteld en worden niet verzonnen.

## Technische keuze

De kleine Node-runtime onder `agent/` gebruikt alleen `GET /api/states`, een scheduler, sensorwijziging als trigger en atomair lokaal JSON-geheugen. Hij draait zonder geopende kaart. Sinds PR #106 is er ook een experimentele Home Assistant-app met een Ingress-pagina voor telefoon en tablet. Praktische validatie op de eigen HA-host en iPhone staat nog open. De runtime heeft geen actuator en geen betaalde provider. HomeHub is niet nodig voor functioneren.

## Volgende stappen

1. Verifieer in TestLab en daarna in de eigen HA welke entiteiten, eenheden, tijdstempels en recorder-statistieken beschikbaar zijn. Stel praktijk, water, gasbedrag en eventuele Daikin-data expliciet in.
2. Voeg een historische bronadapter toe voor uurlijkse energie- en prijsdata; hergebruik de bestaande balans- en kwartiermotoren waar hun contract past. Kalibreer voorspellingen op werkelijke uitkomsten.
3. Test de gebouwde Home Assistant-app op de eigen HA-host: installatie, herstart, tokenbeheer, lokale opslag en de afgeschermde Ingress-pagina op een fysieke iPhone. De HACS Agent-tab gebruikt op iPhone nog geen live verbinding met de app; de aparte zijbalkpagina is het huidige mobiele pad.
4. Status-API op loopback en het tabblad **Agent** zijn als eerste alleen-lezen interface gebouwd. De kaart toont “niet verbonden” zonder verse backend-heartbeat. Onderzoek later of een door Home Assistant ondersteund interfacecontract de app-status ook veilig in de kaart kan tonen.
5. Voeg een configureerbare read-only AI-providerinterface toe met lokale en mock-modus. Externe providers blijven uit totdat kosten en datadeling afzonderlijk zijn goedgekeurd.
6. Ontwerp desgewenst een apart uitvoeringspad voor laadpaal, apparaten en HA-schrijfrechten. Vereis expliciete toestemming, verlopen goedkeuring, idempotentie, veiligheidscontrole en TestLab-validatie. Geen automatische activering vanuit een opgeslagen beslissing.

## Thermische intelligentie voor praktijkruimte en woonhuis

De volgende uitbreiding begint **alleen lezend**. Temperatuursturing mag pas worden aangezet na afzonderlijke toestemming en fysieke veiligheidsproeven.

### Praktijkruimte: opwarmtijd en afspraken

1. **Databronnen vaststellen.** Configureer de echte entity-ID's voor binnentemperatuur, thermostaatstatus en setpoint, relevante verwarmingsenergie, buitentemperatuur en eventueel raamcontacten. De praktijkmeter uit de bestaande Energiehuis-berekeningen blijft de kostenbron. Ontbrekende of verouderde gegevens geven een expliciete onzekerheid; er wordt geen thermostaat of kalender verzonnen.
2. **Opwarmmodel leren.** Registreer per verwarmingsperiode begin- en eindtemperatuur, duur, buitentemperatuur, ingesteld vermogen en energieverbruik. Schat de opwarmtijd per buitentemperatuurklasse met een betrouwbaarheidsinterval. Houd rekening met afkoeling, zoninstraling en seizoensverandering. Vergelijk elke voorspelde opwarmtijd achteraf met de werkelijke tijd en kalibreer alleen de statistische parameters.
3. **Advies op goedkope uren.** Vergelijk voor een gewenste gebruikstijd een gewone start met voorverwarmen tijdens goedkope stroomuren. Bereken comfort bij aanvang, totale kWh, kosten inclusief tarieven en het risico dat de ruimte te vroeg afkoelt. Goedkope stroom is geen besparing als langer stoken meer energie kost. Toon het voorstel en de aannames zonder thermostaatcommando.
4. **Optionele agenda.** Koppel afspraken pas na toestemming voor toegang tot die agenda. Lees bij voorkeur alleen begin- en eindtijden van praktijkafspraken; sla geen cliëntnamen of afspraakinhoud op in het agentgeheugen. Voeg handmatig instelbare gebruiksvensters toe als alternatief. Pas een advies aan bij verplaatsen of annuleren van een afspraak.
5. **Latere uitvoering.** Alleen met aparte goedkeuring: setpoint of thermostaat aansturen binnen configureerbare comfort- en veiligheidsgrenzen, met handmatige voorrang, maximale voorverwarmtijd, foutafslag bij ontbrekende sensoren en een duidelijke rollback naar de bestaande automatisering.

### Woonhuis: airco, comfort en zonneoverschot

1. Maak voor de beschikbare airco/Daikin en ruimtetemperaturen eerst een read-only meetbeeld. Valideer of status, setpoint en daadwerkelijk verbruik betrouwbaar zijn.
2. Voorspel hoe lang voorverwarmen of koelen duurt en welke temperatuur bij thuiskomst of gebruik haalbaar is. Gebruik een comfortband, buitentemperatuur, prijsvensters en eventuele zonneprognose. Vergelijk met een basislijn zonder agentadvies.
3. Maak in de zomer een **advies** voor koelen met aantoonbaar PV-overschot. Trek eerst huishoudverbruik, praktijk en auto af; gebruik geen verouderde P1- of PV-waarden. Vergelijk eigenverbruik met de gemiste terugleveropbrengst en voorkom onnodig koelen of discomfort.
4. Toekomstige airco-aansturing vereist aparte toestemming, caps op temperatuur en looptijd, handmatige override, detectie van open ramen of afwezigheid waar sensoren bestaan, en TestLab plus praktijkvalidatie. Bestaande HA-automatiseringen worden niet stilzwijgend aangepast.

### Slim laden: van voorstel naar eventuele uitvoering

De huidige laadadviseur blijft alleen adviserend. Een latere uitvoeringsfase mag pas na aparte toestemming voor start/stop en stroom- of limietwijzigingen. Eerst zijn een volledige sessieplanning, vertrektijd, benodigde kWh, betrouwbare kwartierprijzen, zonneprognose, netbelasting, Cupra/Alfen-status en een vergelijking met de bestaande slimme laadstrategie nodig. Daarna volgt een dry-run met gemeten uitkomsten. De 1×40 A-aansluiting, bestaande Active Load Balancing en de laadpaalbeveiligingen blijven leidend. Geen voorstel mag vanuit een opgeslagen goedkeuring automatisch fysieke bediening activeren.

### Acceptatie en privacy

- Rapporteer per advies de verwachte comforttijd, kosten, kWh, onzekerheid, gegevenskwaliteit en achteraf gemeten uitkomst. Besparing blijft **simulatie** totdat een betrouwbare tegenvergelijking bestaat.
- Test winter/zomer, negatieve prijzen, zonoverschot, ontbrekende thermostaatdata, uitval van HA, verplaatste afspraken, handmatige bediening, herstart en dubbele triggers.
- Houd persoonlijke doelbedragen, agenda-inhoud en ruwe energiereeksen uit openbare release notes en externe AI-diensten. Externe kalender- of AI-uitwisseling en elke apparaatsturing blijven uit totdat daar afzonderlijk toestemming voor is gegeven.

## Toekomstig HomeHub Agent Center

Een gemeenschappelijk interfacecontract kan `agentId`, `version`, `capabilities`, `status`, `heartbeatAt`, `tasks`, `memorySummary`, `approvals`, `activities`, `costs` en `permissions` bevatten. Elke activiteit draagt een tijdstempel, bronkwaliteit en trace-ID. Goedkeuringen dragen een voorstel-ID, risicoklasse, geldigheid en beslissing; de agent zelf bepaalt geen bevoegdheden. Latere deelnemers: Energy Agent, TestLab Quality Agent, BBQ Pitmaster Agent, Douglas Bouw Agent, Family Planner Agent en Innovation Agent. HomeHub blijft in deze opdracht ongewijzigd.
