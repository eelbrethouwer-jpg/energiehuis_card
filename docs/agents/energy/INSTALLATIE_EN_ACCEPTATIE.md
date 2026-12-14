# Energy Agent — installatie- en acceptatiepakket (read-only proefperiode van 7 dagen)

**Status: voorbereid. NIET geïnstalleerd en NIET geactiveerd.** Installeren mag pas na (1) jouw expliciete toestemming en (2) een onafhankelijk reviewoordeel op de exacte commit. Een ontbrekende review is geen GO. Energy Agent-productie is door de reviewer op **NO-GO** gezet; dit pakket maakt de proef mogelijk, het geeft zelf geen vrijgave.

## 1. Wat de agent doet — en niet
- Draait als Home Assistant-app (Docker, `node:22-alpine`), 24/7, ook zonder geopend dashboard.
- **Alleen lezen:** toestanden en recorderhistorie via de HA-API. `features.deviceControl` staat hard uit; `simulation: true`; geen AI-provider (`aiProvider: none`); geen netwerkverkeer naar derden. Goedkeuren/afwijzen legt alleen een beslissing vast (`approvals_ui` standaard uit).
- Schrijft uitsluitend in `/data` (`agent-state.json`, `.history.json`, `.audit.jsonl`).

## 2. Technische controle (stand van zaken)
| Onderdeel | Status | Bewijs / wat nog moet |
|---|---|---|
| App-verpakking (`energy_agent_app/config.yaml`, Dockerfile, `start.cjs`, runtime-kopie) | **Statisch gecontroleerd**; kopie identiek aan `agent/` (`node scripts/build-agent-app.cjs`, `tests/energy-agent-app.test.cjs`) | **Docker-build niet uitgevoerd:** in de ontwikkelomgeving ontbrak een containerdaemon. Eerste echte build gebeurt bij installatie (zie 4). |
| Runtimeversie | `node:22-alpine`; tests gedraaid onder Node 22.23.5 | Node 20/24 niet gedraaid. |
| Configuratievalidatie | `validateConfig` + `start.cjs`: ontbrekend token, ongeldige `entities_json`, `0`/leeg = "niet ingesteld" (geen verzonnen waarde) | Getest in `energy-agent*.test.cjs`. |
| Historie behouden bij herstart/update | `JsonStore`/`History` met transactie onder lock; oude velden blijven | `remediation-core`, `herstel2-opslag`. **Nieuw (CORE-03):** beschadigde geneste gegevens (bijv. een prognose met `components: 123`) vervallen zonder crash; het origineel blijft als `.invalid-<tijd>` bewaard; een onbekend toekomstig schema wordt nooit aangeraakt (`tests/herstel4.test.cjs`). |
| Veilige herstart / uitval van Home Assistant | Retries, `data_quality`-waarnemingen, geen waarde bij ontbrekende meting; hartslag/gezondheid (`offline/degraded/failing`) | Unit-/integratietests; **praktijk: HA-herstart en netwerkuitval nog niet getest.** |
| Geen ontbrekende waarde als nul | `reading()` geeft `null` + kwaliteit; ook de dagcontrole controleert dit | Getest; praktijkcontrole dag 1–7. |
| Tokenverwerking | Token alleen als app-optie (`password`-type) en als omgevingsvariabele `HA_TOKEN` naar het kindproces; `runtime-config.json` bevat geen token (de app-test controleert het configuratiebestand en de opstart met een nep-token). **Niet aangetoond:** dat het token nooit in een logregel of foutmelding verschijnt; controleer dit op dag 1 in het HA-applog |  `energy-agent-app.test.cjs`. Gebruik een aparte HA-gebruiker zonder beheerdersrechten; het token is **niet** technisch alleen-lezen (HA kent dat niet). |
| Read-only gedrag / apparaatbesturing uit | Policy engine blokkeert voor iedere agent de effecten `physical`, `paid`, `external_write`, `data_export` (en onbekende effecten); `deviceControl:true` wordt bij het laden geweigerd; de toolregistry toont de permissies | `energy-agent-core`, `remediation-core`. |
| Veilige terugval | Vorige app-versie herinstalleren; `/data` blijft; 0.1.0 negeert nieuwe velden | Terugdraai-oefening staat in het acceptatieplan (dag 0). |
| Ingress-weergave (mobiel) | `tests/browser/agent-app-ingress.cjs` **geslaagd** (390/768/1280 px, Chromium) en `agent-tab.cjs` (320–1280 px) op 14-12-2026 | **Niet getest:** echte HA-Ingress, echte iPhone, WebKit. |

## 3. Functionele dekking per bron
| Wens | In de agent aanwezig | Praktijkbewijs nodig |
|---|---|---|
| HomeWizard P1 (`net`) | `net` → import/export (W of kW) | Entiteit en teken (import/export) controleren op dag 1 |
| GoodWe-zonnepanelen (`solar`) | `solar`, zonneoverschot per uur (`patterns.solar`), melding "ongebruikte zonnestroom" | Eenheid en nacht-nulwaarden |
| Alfen-laadpaal (`charger`) | `charger`; huis exclusief auto | Entiteit `actief vermogen totaal` |
| Cupra Born | Geen eigen koppeling: de auto is zichtbaar via de Alfen; laadplanning voor sessies van **30 en 40 kWh** (instelbaar), vertrektijd, rendement, max. kW | Echte sessies vergelijken met het advies; accu-% wordt niet gelezen |
| Praktijkruimte (`practice`) | Submeter; huis = net + zon − laadpaal − praktijk, alleen als alle bronnen vers zijn | Submeter-entiteit configureren (staat standaard leeg) |
| Huisverbruik excl. laadpaal en praktijk | `powerW.house` (afgeleid) naast `houseTemplate` (HA-template) — nooit door elkaar | Beide waarden vergelijken |
| Dynamische Zonneplan-tarieven | Prijsverloop met publicatiemoment; verouderd/ambigu = "onzeker", geen laadplan | Controleren of de sensor `forecast` + publicatietijd levert |
| Volledige laadsessies 30–40 kWh | `charging.cjs`: dekking, afgeleide vakken onzeker | Praktijk: minimaal één echte sessie |
| Maandprognose en maanddoel € 200 | `forecast.cjs`: ondergrens zonder gas; "op koers" alleen bij volledige onderdelen; doel instelbaar (`monthly_target_eur`) | Vergelijken met de maandafrekening |
| Historische trends | `patterns.cjs`, uurhistorie 90 dagen, backfill uit recorder | Backfill kwaliteit na dag 1 |
| Signalen bij afwijkingen | Balansafwijking, dure import, onbenutte zon, datakwaliteit | Valse alarmen turven (zie criteria) |

**Soorten maandresultaat (vanaf ronde 5):** *gemeten* (stand uit de sensor), *geschat* (`estimated_final`: stand uit het laatste kwartier), *gedeeltelijk* (`partial`), *niet vergelijkbaar* (`not_comparable`) en *legacy/onbevestigd* (`legacy_unconfirmed`: een claim uit een oudere versie zonder bronbewijs; de oorspronkelijke waarde blijft bewaard als `legacyActualEur`). Een bewezen "definitief" bestaat niet: geen bron bevestigt een afgesloten maand. HA-app blijft de zelfstandige verpakking en terugval; niets in dit pakket installeert of activeert.

## 4. Installatie (pas na jouw toestemming en review)
1. Maak een **aparte HA-gebruiker zonder beheerdersrechten** en een lang-geldig token. Plak het alleen in het app-optieveld `ha_token` (niet in chat, issue of bestand).
2. Voeg de repository toe als app-repository in HA, installeer *Energiehuis Energy Agent* en vul `entities_json` met **bestaande** entiteiten (zie `config.example.json`). Laat `approvals_ui` uit.
3. Start de app, open **Energy Agent** in de zijbalk (Ingress) en controleer het statusblok bovenaan: draait · laatste/volgende analyse · ontbrekende gegevens.
4. Noteer app-versie, commit en tijdstip in issue #116 (zonder token of persoonlijke meetwaarden).

**Terugdraaien:** app stoppen of vorige versie installeren; `/data` blijft staan. Niets in HA, de kaart of je automatiseringen is gewijzigd.

## 5. Zevendaags acceptatieplan (read-only)
De agent verzamelt, analyseert en adviseert; hij voert **niets** uit.

Dagelijkse controle (2 minuten): `node scripts/energy-agent-dagcontrole.cjs /pad/naar/agent-state.json` (leest alleen; exit 0 = geen waarschuwing) **plus** een blik op de agentpagina (telefoon én Ingress).

| Dag | Doel | Controles en foutscenario |
|---|---|---|
| 0 | Terugdraai-oefening | Installeer, stop, installeer de vorige versie, start opnieuw: historie intact |
| 1 | Bronnen kloppen | Elke entiteit: eenheid, teken (import/export), vers; geen nul bij ontbrekende waarde; backfill gelukt |
| 2 | Herstart | App herstarten; HA-core herstarten tijdens de analyse; na herstel binnen 30 min weer gezond, historie en voorstellen behouden |
| 3 | Uitval | Netwerk/HA 1 uur onbereikbaar (of token tijdelijk ongeldig): status `offline`/`failing`, **geen** verzonnen waarden, herstel zonder handmatig ingrijpen |
| 4 | Laadsessie | Minimaal één echte laadsessie (30–40 kWh): advies, uitkomst en kosten vergelijken met de werkelijkheid; geen besturing |
| 5 | Prijzen | Zonneplan: verouderde/ontbrekende prijs geeft "onzeker", geen plan |
| 6 | Maandbeeld | Prognose vs. werkelijke stand; maanddoel € 200; ondergrens zonder gas klopt |
| 7 | Eindbeoordeling | Alle criteria hieronder; verslag in issue #116 |

**Succescriteria (alle moeten gelden):**
1. Gezond ≥ 99 % van de dagen; elke storing zichtbaar en zelf hersteld.
2. 0 gevallen van een ontbrekende waarde die als nul is gebruikt; 0 onbegrepen crashes na herstart.
3. Opslag nooit stilzwijgend verloren; `.corrupt-/.invalid-`-bestanden alleen met uitleg.
4. Maandprognose binnen ± 15 % van de afrekening (of expliciet "onzeker/ondergrens").
5. ≤ 1 vals alarm per dag; elk advies is herleidbaar tot meetwaarden.
6. Geen enkele schrijfactie of apparaatopdracht in het auditlog.
7. Agentpagina leesbaar op de telefoon en in Ingress zonder horizontaal scrollen.

**Stopcriteria (direct app stoppen en melden):** een apparaatopdracht of schrijfactie naar HA; token zichtbaar in log/pagina; verbruik van CPU/geheugen dat HA hindert; permanente crashlus.

## 6. Wat de agentpagina nu al toont — en wat ontbreekt
Aanwezig: draait/gezondheid, laatste en volgende analyse, bevindingen, advies, ontbrekende gegevens (datakwaliteit), voorstellen en hun beoordeling, verwachte besparing, vastgestelde besparing (`savings`). Mobiel en Ingress zijn met de browsertests nagelopen (zie 2).
Nog niet aangetoond: weergave in de echte HA-app op iPhone.
