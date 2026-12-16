# Werkstroom A — Energy Agent en AI Advies (16-12-2026)

Branch `claude/energy-advies-orchestrator`, gebouwd **op** `claude/herstel-7` (a843f2d): dat is de actuele Energy Agent 0.2.0 inclusief de herstelfixes van ronde 7. Die branch is nog niet onafhankelijk beoordeeld en niet gemerged; deze branch erft die status.

## 1. Gecontroleerde huidige situatie (uit de code, niet uit eerdere prompts)
- `agent/` is een **los Node-proces** (`run.cjs start`): analyse bij start, elke 15 min en bij wijziging van P1/PV/laadpaal/prijs; max één analyse tegelijk; heartbeat; eigen opslag (`stateFile`, `*.history.json`). Het draait dus **al onafhankelijk van het geopende dashboard**; de kaart is alleen client.
- Aanwezig: prijslezing uit HA-prijssensor, laadplanning 30/40 kWh tot vertrektijd (`energy/charging.cjs`, `planning.cjs`), patronen (anomalie, zonneoverschot, praktijkruimte), maandvoorspelling/-doel, simulatie-besparing (`intelligence.cjs`), goedkeuringen (alleen vastleggen), status-API op loopback + Ingress-app (`energy_agent_app/`).
- De kaart had al een tab **Agent → Inzichten**. Geen sluipverbruik, geen hoofdschermadvies, geen historie/status-segmenten, geen betrouwbaarheid per advies.
- Baseline vóór mijn wijzigingen: `node --test tests/*.test.cjs` = 794 tests, 792 geslaagd, 0 mislukt, 2 overgeslagen.

## 2. Wat is gebouwd (feature, alleen adviserend)
| Eis | Uitkomst |
|---|---|
| Nieuw onderdeel AI Advies in de navigatie | Tab **AI Advies** (was "Agent") met segmenten **Advies · Historie · Status** (`19-navigation-31.js`, `23-energy-agent.js`) |
| Belangrijkste advies op het hoofdscherm | Compacte kaart boven de metrics op Home. **Alleen** zichtbaar als `agent_status_url` is ingesteld of de agent eerder bereikbaar was (anders mislukte aanvraag bij elke weergave). Bij oude heartbeat gedimd met waarschuwing |
| Uitleg waarom | "Waarom", "Wat kun je doen" en uitklapbare **Berekening** (directe kosten, schema-kosten, verschil, blokken) |
| Besparing met onderbouwde berekening | Alleen `savingBasis='simulation'` met baseline- én verwachte kosten; anders "nog niet berekend". Nooit een bedrag zonder berekening (test) |
| Betrouwbaarheid en actualiteit | Per advies: hoog/matig/laag/onbekend + redenen (bron verouderd/ontbreekt, prijsverwachting niet aantoonbaar, simulatie ≠ "hoog") |
| Agentstatus + laatste succesvolle analyse | Status-segment: live/geen recente heartbeat/fout/niet verbonden; heartbeat uit de toekomst telt niet als live |
| Ontbrekende of verouderde gegevens | Per bron "actueel / verouderd / ontbreekt", samenvatting op Advies |
| Historie | Laatste 30 adviezen, markering actueel/verlopen/vervangen |
| Sluipverbruik (nieuw) | `agent/energy/standby.cjs`: mediaan van het laagste nachtvermogen (00–06 u) over ≥ 7 nachten met ≥ 3 meetuur; jaarkWh; eurobedrag **alleen** met gemeten gemiddeld tarief; zonder genoeg data géén cijfer. Advies vanaf 150 W (werkafspraak, benoemd in de tekst) |
| Overige modules | Cupra-laadmomenten (`charge_plan`, 30/40 kWh), Zonneplan-prijzen (prijssensor-attributen), zonne-overschot (`solar`), afwijkend verbruik (`anomaly`), praktijkruimte (`practice`), €200-budget (`budget`/`goal`) bestonden al en zijn nu in één weergave ontsloten |
| Fictieve data | Alleen in tests en in de als **TESTDATA** gemarkeerde demo-status (`demo:true`) |

Vastgesteld door Eelco (16-12-2026): de auto laadt met **maximaal 6,7 kW** (vermogen; gelezen als kW, bevestigen). `charging.maxChargeKw` staat daarom op 6,7 in `agent/config.example.json`; een test borgt dat 30 en 40 kWh nooit boven 6,7 kW worden ingepland en haalbaar blijven tot 07:00. Open: de Cupra-SoC wordt niet gebruikt (`sessionKwh` is configuratie); het advies stuurt niets aan; de Alfen-instelling en de **load balancing in Home Assistant** (Eelco, 16-12-2026) blijven leidend: 6,7 kW is een **bovengrens**, het werkelijke vermogen kan lager zijn. Het advies rekent met de bovengrens en meldt dat expliciet; **Gebouwd (16-12-2026):** `agent/energy/charge-power.cjs` leidt het waargenomen laadvermogen af uit de eigen uurhistorie (alleen volledige uren met vier gemeten kwartieren ≥ 1 kW, mediaan, minstens 12 uren, nooit boven de bovengrens). Het laadplan rekent dan met `min(6,7 kW; waargenomen mediaan)` en meldt de herkomst (`powerBasis`, aanname en betrouwbaarheid); te weinig historie of `charging.useObservedPower:false` = bovengrens met expliciete waarschuwing. Effect (test): bij waargenomen 4 kW past 40 kWh niet meer in 10 uur en wordt niet als haalbaar voorgesteld. Aanname: dezelfde load-balancing-omstandigheden als in de historie; een veranderde instelling vraagt nieuwe laaduren.

## 3. Veilige gegevenskoppeling met Home Assistant — expliciete controle
**Vraag:** kan de voorgestelde authenticatie (README: "langdurig toegangstoken voor een account dat alleen de benodigde gegevens mag zien") alleen-lezen **afdwingen**?
**Antwoord: nee, niet via het token.** Een HA *long-lived access token* krijgt de rechten van de gebruiker die het aanmaakt; HA kent geen alleen-lezen- of entiteit-gescoped token. Een niet-beheerder is minder krachtig, maar kan in de praktijk nog steeds services aanroepen. (Dit is uit mijn kennis van HA; de officiële HA-documentatie was vanuit deze omgeving **niet bereikbaar en niet geverifieerd** — controleer dat vóór installatie.)
Wat wél is bewezen (tests): de HA-lezer in de agent doet **uitsluitend `GET`** op `/api/states` en `/api/history/period`, volgt **geen doorverwijzing** (een 307 naar `/api/services/...` wordt niet gevolgd) en de runtime bevat geen service-/WebSocket-schrijfcode. Dat is **afdwinging in agentcode**, niet in HA: een bug of een gecompromitteerde agent met het token kan het wel misbruiken.
**Ontwerp om dat dicht te zetten (voorbereid, niet geïnstalleerd):**
1. **Leesproxy** (bestaat in `claude/platform-rc3`: `platform/connectors/ha-read-proxy.cjs`): enige houder van het HA-token; staat alleen `GET` van een allowlist van entiteiten toe. De Energy Agent krijgt de proxy-URL en **nooit het token**. Dit is de enige variant die alleen-lezen daadwerkelijk afdwingt.
2. Een aparte, **niet-beheerder** HA-gebruiker `energy-agent` voor dat token (beperkt de schade; geen garantie).
3. Netwerk: agent-runtime bereikt alleen de proxy; geen route naar HA-services/Proxmox.
4. Tokenbestand 0600 (`HA_TOKEN_FILE`), nooit in omgeving/log/repo (bestaande regels); intrekken in HA-profiel.
Tot de proxy bestaat en is gevalideerd: **geen koppeling met productie-HA** (voorstel: eerst de HA-Ingress-app lokaal draaien — die leest binnen HA zelf — óf proxy van RC3 hergebruiken).

## 4. Uitgevoerde lokale tests
`node --test tests/*.test.cjs` = 804 tests, 802 geslaagd, 0 mislukt, 2 overgeslagen (waarvan 12 nieuwe in `tests/energy-advies.test.cjs`). Twee bestaande tests zijn **bewust bijgewerkt** op de nieuwe tabnaam "AI Advies" (labels in `v3-navigation.test.cjs` en 3 browsertests); er is niets verwijderd of verzwakt. Chromium-browsertests: `ai-advies` (5 PASS: 320/390/768/1280 px + agent onbereikbaar), `agent-tab`, `agent-app-ingress`, `live-cockpit-home`, `live-cockpit-immersive`, `regisseur-cockpit`, `mobile-visual`, `charging-suggestions`, `battery-finance`, `personal-battery-comparison`: alle exit 0. Gesynchroniseerde HA-app-runtime (`scripts/build-agent-app.cjs --check`) OK; `scripts/build.cjs --check` OK.
Niet gedaan: WebKit, echte HA, echte prijzen/laadpaal, fysieke iPhone, GitHub Actions.

## 5. Risico's en blokkades
HA-token kan niet alleen-lezen zijn (zie 3); basis `herstel-7` nog zonder onafhankelijke review; sluipverbruik is een **bovengrens** (nacht-apparaten); drempel 150 W is een afspraak; `maxChargeKw` onbekend; besparing blijft simulatie tot gemeten uitkomsten; hoofdschermadvies vereist een vanaf de telefoon bereikbaar statusadres (Ingress-app blijft de iPhone-route).

## 6. Installatie (nog niets geïnstalleerd) en acceptatiecriteria
Installatie volgt na akkoord en `docs/platform/STAPPENPLAN_ELCO.md`; dry-run eerst (`agent/run.cjs once` op fictieve config).
Acceptatie: (1) AI Advies zichtbaar op iPhone met testdata gemarkeerd; (2) geen advies bij ontbrekende prijs/sensor; (3) geen enkel verzoek behalve GET op de proxy; (4) 7-dagen alleen-lezen proef met dagcontrole (`scripts/energy-agent-dagcontrole.cjs`); (5) onafhankelijke review van Energy + proxy.
## 7. GO/NO-GO voor ChatGPT
**GO MET OPMERKINGEN** voor review van de code (adviserend, getest). **NO-GO** voor koppeling met productie-HA tot de leesproxy is gevalideerd en `maxChargeKw` is vastgesteld.
