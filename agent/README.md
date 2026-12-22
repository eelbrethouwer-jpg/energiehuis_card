# Energiehuis Energy Agent — lokale runtime

De eerste runtime draait als apart Node 20+ proces naast Home Assistant. De HACS-kaart blijft een client en is geen scheduler. De runtime leest uitsluitend `GET /api/states`; hij bevat geen Home Assistant servicecall of actuatorcode. De bestaande optionele laadbediening van de kaart staat hier los van.

## Starten

1. Kopieer `config.example.json` naar `config.json` buiten de repository of in deze map. Vul de URL en alleen daadwerkelijk aanwezige optionele entiteiten in. `praktijk`, `waterToday` en `gasCostMonth` zijn niet automatisch bekend.
2. Maak in Home Assistant een langdurig toegangstoken voor een account dat alleen de benodigde gegevens mag zien. Lever het als omgevingsvariabele `HA_TOKEN` aan het proces; zet het niet in JSON of Git.
3. Draai `node agent/run.cjs once agent/config.json` voor één analyse, `node agent/run.cjs start agent/config.json` voor de achtergrondservice en `node agent/run.cjs status agent/config.json` voor de opgeslagen status.

De configuratie is standaard simulatie. `deviceControl: true` en `ai: true` worden geweigerd. `stateFile` bevat lokale observaties, beslissingen en goedkeuringen. Bewaar dit bestand privé en maak er een back-up van. De runtime schrijft het atomair en bewaart maximaal 500 observaties en 200 beslissingen. Een goedkeuring kan uitsluitend een beslissing registreren; er bestaat geen pad naar fysieke actie.

De agent analyseert bij start en vervolgens elke 15 minuten. Elke minuut kijkt hij of P1, PV, laadvermogen of prijs gewijzigd is en analyseert dan opnieuw. Er loopt maximaal één analyse tegelijk. Bij HA-uitval meldt hij `error` en probeert de volgende poll opnieuw. `status` toont de laatst opgeslagen heartbeat en analyse; `active` betekent alleen dat het proces ten tijde van die heartbeat werkte. Na een onverwachte crash is het statusbestand geen bewijs van een nog draaiend proces.

Bij een tijdelijke netwerkfout, time-out of HA HTTP 502/503/504 wordt de alleen-lezende gegevensaanvraag één keer herhaald na één seconde. Elke poging heeft een limiet van 20 seconden. Een 401 wordt niet herhaald: controleer dan het toegangstoken. Herhaalde foutmeldingen van de minuutcontrole worden tijdens dezelfde storing maximaal eens per vijf minuten gelogd; de heartbeat en status blijven de werkelijke laatste succesvolle analyse tonen.

De draaiende Windows-runtime biedt op dezelfde pc `http://127.0.0.1:8765/status` als **alleen-lezen** status-API. Hij luistert uitsluitend op loopback, accepteert alleen GET en staat browsertoegang alleen toe vanuit de ingestelde HA-origin. De tab **Agent** in de HACS-kaart probeert dit adres standaard. Op een iPhone of andere pc werkt `127.0.0.1` niet als verwijzing naar de Windows-pc; installeer daarvoor de aparte Home Assistant-app uit `energy_agent_app/` en open zijn Ingress-pagina via de HA-zijbalk. De kaart-tab toont intussen eerlijk “Niet bereikbaar”. Via `agent_status_url` kan de kaart een andere, reeds veilig beschikbare URL gebruiken. Stel geen publieke statuspoort open voor deze test.

De tab onderscheidt gemeten stroomkosten, een mogelijk **gesimuleerd** voordeel van laadadvies en aangetoonde besparing. Die laatste blijft onbekend totdat werkelijke uitkomsten en een betrouwbare tegenvergelijking beschikbaar zijn. Laden starten en stoppen is in deze runtime onmogelijk. Bij `once` stopt de opgeslagen agentstatus na de analyse; alleen `start` houdt het proces draaiend.

## Eerste analyse

De agent controleert sensorleeftijd en kwaliteit, toont expliciet ontbrekende of verouderde bronnen, herkent dure netafname en mogelijke onbenutte zonnestroom. Een gescheiden woningwaarde wordt alleen berekend als net, PV, laadpaal én praktijkmeter vers zijn. Zonder praktijkmeter blijft `house` onbekend en staat de bestaande huistemplate apart als `houseTemplate`. Kosten zijn gemeten Home Assistant waarden; het maandtotaal is alleen compleet als ook een gasmaandbedrag is geconfigureerd en beschikbaar. Na vier kalenderdagen met beide kostenbronnen volgt een **indicatieve** lineaire maandraming met een brede onzekerheidsmarge. Dit is geen getraind voorspellingsmodel.

Hoe oud een waarde mag zijn, verschilt per bron:

| Bron | Geldig |
| --- | --- |
| Net, zon, huis, praktijk en overige | `sensorMaxAgeMinutes` (standaard 30 minuten) |
| Stroomprijs | 120 minuten, of langer als `sensorMaxAgeMinutes` hoger staat |
| `gasToday`, `electricityCost*` | zolang de laatste wijziging van vandaag is (Nederlandse tijd), hooguit 24 uur |
| Laadpaal op 0 W | zolang dezelfde Alfen recent (`sensorMaxAgeMinutes`) een spanning, netfrequentie of temperatuur meldt |
| Laadpaal boven 0 W | `sensorMaxAgeMinutes` |

De bereikbaarheid wordt herkend aan sensoren met hetzelfde naambegin, bijvoorbeeld `sensor.alfen_…`. Zonder zo'n recente meting blijft een stille laadpaal `stale`; hij wordt nooit als 0 W aangenomen. Een oude maar geldige waarde toont het moment van de laatste wijziging (`lastChanged`).

De optionele zuivere laadsimulatie (`chargingAdvice: true` met `chargingScenario`) vergelijkt directe, goedkoopste, zonnestroom-, gecombineerde en bestaande planning onder dezelfde kwartier- of uurslots. De scenario-invoer moet expliciet `now`, `departAt`, `neededKwh`, `maxChargeKw`, `efficiency`, `exportOpportunityEurKwh` en slots met `start`, `durationMinutes`, `priceEurKwh`, `solarKw`, `availableKw` bevatten. Zonder betrouwbare invoer verschijnt geen planning. `existingScheduleStarts` is optioneel. Dit zijn **scenario’s**, geen gemeten besparingen of laadopdrachten. De bestaande load balancing blijft leidend.

## Versie 0.2: geheugen, patronen, laadplanning en beoordeling

- **Opbouw.** `core/` is herbruikbaar door andere agents (opslag, policy en tool registry, goedkeuringen, auditlog, scheduler, AI-providerinterface, health); `energy/` bevat de energielogica. Zie [docs/agents/ARCHITECTURE.md](../docs/agents/ARCHITECTURE.md).
- **Extra configuratie** (zie `config.example.json`): `charging`, `historyRetentionDays` (90), `historyBackfillDays` (0 = uit), `approvalsUi` (uit), `aiProvider` (`none` of `mock`).
- **Lokale pagina.** `http://127.0.0.1:8765/` toont dezelfde pagina als de Ingress-app.
- **Beoordelen.** Via `run.cjs review` of, met `approvalsUi`, via de knoppen. Beide leggen alleen een beslissing vast.

## Architectuurkeuze

De runtime kan ook in de Home Assistant-app in `energy_agent_app/` draaien. Die app biedt via Home Assistant Ingress een aparte statuspagina voor iPhone, zonder een netwerkpoort in het thuisnetwerk te openen. De Windows-variant blijft bruikbaar voor lokale tests. De runtime heeft alleen een uitgaande read-only HA-koppeling en lokaal JSON-geheugen. Er is geen externe AI-verbinding.
