# Herstel na onafhankelijke review — traceerbaarheid (13-12-2026)

Basis van de review: `energiehuis_card` `6e300b8..3fd4d3f`, `bbq_planner_card` `831466a..c895eed`. Alle 27 bevindingen zijn met een falende test op de oude code gereproduceerd en daarna hersteld. **Herreview (ChatGPT, 13-12):** 8 statisch geverifieerd, 19 opnieuw geopend; tweede herstelronde hieronder.

Testcommando en resultaat: zie [bewijsbestand](../evidence/2026-12-13-remediation-evidence.md). Regelnummers gelden voor de genoemde commit en tonen alle wijzigingen van die commit in het bestand.

| ID | Ernst | Status | Commit ronde 1 | Commit ronde 2 | Na nachtreview 1 | Ronde 4 (14-12, na 04:00) |
| --- | --- | --- | --- | --- | --- | --- |
| QUALITY-01 | BLOCKER | OPEN — isolatie BLOCKED (pakket klaar, niet uitgevoerd) | `0b4073b` | `b2e99d7` | `1242bae` | `a8aea9d` (pakket; isolatie niet aangetoond) |
| CORE-01 | HOOG | VERIFIED (statisch, nachtreview 1) | `0b4073b` | `b2e99d7` | – | – |
| CORE-02 | MIDDEL | VERIFIED (statisch, nachtreview 1) | `0b4073b` | `b2e99d7` | – | – |
| CORE-03 | MIDDEL | REVIEW_READY (vierde ronde) | `0b4073b` | `b2e99d7` | `1242bae` | `e63d96b` |
| ENERGY-01 | HOOG | VERIFIED (statisch, nachtreview 1) | `2875cb3` | `eb80d2b` | – | – |
| ENERGY-02 | HOOG | VERIFIED (statisch, herreview) | `2875cb3` | – | – | – |
| ENERGY-03 | HOOG | VERIFIED (statisch, nachtreview 1) | `2875cb3` | `eb80d2b` | – | – |
| ENERGY-04 | HOOG | VERIFIED (statisch, herreview) | `2875cb3` | – | – | – |
| ENERGY-09 | HOOG | VERIFIED (statisch, nachtreview 2 op 14-12 04:00) | `2875cb3` | `eb80d2b` | `1242bae` | – |
| ENERGY-10 | MIDDEL | VERIFIED (statisch, nachtreview 1) | `2875cb3` | `eb80d2b` | – | – |
| PITMASTER-01 | HOOG | VERIFIED (statisch, nachtreview 2 op 14-12 04:00) | `1297235` | `d55da20` | `78b7e67` | – |
| PITMASTER-02 | HOOG | VERIFIED (statisch, herreview) | `1297235` | – | – | – |
| PITMASTER-03 | MIDDEL | VERIFIED (statisch, nachtreview 2 op 14-12 04:00) | `1297235` | `d55da20` | `78b7e67` | – |
| PITMASTER-04 | MIDDEL | VERIFIED (statisch, nachtreview 2 op 14-12 04:00) | `1297235` | `d55da20` | `78b7e67` | – |
| PITMASTER-05 | MIDDEL | REVIEW_READY (vierde ronde) | `1297235` | `d55da20` | `78b7e67` | `bbq_planner_card` `a34d11a`, `de5ed86` |
| QUALITY-02 | HOOG | VERIFIED (statisch, nachtreview 1) | `bebc2e8` | `a0b42f2` | – | – |
| QUALITY-03 | HOOG | VERIFIED (statisch, herreview) | `bebc2e8` | – | – | – |
| QUALITY-04 | MIDDEL | VERIFIED (statisch, herreview) | `bebc2e8` | – | – | – |
| QUALITY-05 | MIDDEL | VERIFIED (statisch, nachtreview 1) | `bebc2e8` | `a0b42f2` | – | – |
| ENERGY-05 | MIDDEL | VERIFIED (statisch, nachtreview 1) | `c52a8c5` | `eb80d2b` | – | – |
| ENERGY-06 | MIDDEL | VERIFIED (statisch, nachtreview 2 op 14-12 04:00) | `c52a8c5` | `eb80d2b` | `1242bae` | – |
| ENERGY-07 | MIDDEL | VERIFIED (statisch, nachtreview 1) | `c52a8c5` | `eb80d2b` | – | – |
| ENERGY-08 | LAAG | VERIFIED (statisch, herreview) | `c52a8c5` | – | – | – |
| PRODUCT-01 | MIDDEL | VERIFIED (statisch, nachtreview 1) | `107e8ae` | `a0b42f2` | – | – |
| PRODUCT-02 | MIDDEL | VERIFIED (statisch, herreview) | `107e8ae` | – | – | – |
| PRODUCT-03 | MIDDEL | VERIFIED (statisch, herreview) | `107e8ae` | – | – | – |
| PRODUCT-04 | MIDDEL | VERIFIED (statisch, nachtreview 1) | `107e8ae` | `a0b42f2` | – | – |

### QUALITY-01 — Uitvoering van testcode zonder sandbox

- **Ernst:** BLOCKER · **Status:** REVIEW_READY (praktijkbewijs isolatie BLOCKED) · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/quality/agent.cjs, regels 51–52 en 93–99; agent/quality/process.cjs, regel 29
- **Oorzaak:** Testcode draaide op de host; een tijdelijke map werd als afscherming gezien.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/quality01-before.txt
- **Oplossing:** Fail-closed: container zonder mounts en netwerk, image op digest, actieve proeven vóór iedere ronde; host alleen handmatig met --without-isolation.
- **Gewijzigd:** `agent/quality/isolation.cjs`:1-123 · `agent/quality/agent.cjs`:7,12,18,46-48,51,55,58,78-91,93,103,116-118,149 · `agent/quality/run.cjs`:7-9,11,15-21,23-25 · `agent/quality/process.cjs`:24,29,31,36-37
- **Regressietests** (`tests/remediation-isolation.test.cjs`): “QUALITY-01 without an isolation worker nothing runs unless the owner allows the host by hand”; “QUALITY-01 unattended mode stops fail-closed, even with the flag and host override in the configuration”; “QUALITY-01 a runtime that does not actually isolate is rejected by the probes”; “QUALITY-01 a missing runtime or adapter fails closed”; “QUALITY-01 the container gets no mounts, no network, limits, and only the clean checkout”; “QUALITY-01 a hanging worker times out and the container is removed”; “QUALITY-01 configuration requires a pinned image and a non-root user”
- **Commando:** `node --test tests/remediation-isolation.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `0b4073bf03b1e25552784ac1ede627a4160b1389`
- **Restrisico:** Alleen met een nagebootste runtime getest; Docker/Podman ontbreekt. Onbeheerd gebruik blijft uit.

### CORE-01 — Gelijktijdige processen kunnen opslag overschrijven

- **Ernst:** HOOG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/lib.cjs, regels 98–118; agent/run.cjs, regels 13–23
- **Oorzaak:** Lezen-wijzigen-schrijven zonder gedeelde lock.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/core-before.txt
- **Oplossing:** Bestandslock met overname van verlaten locks, transactie met samenvoegen, idempotente goedkeuring.
- **Gewijzigd:** `agent/core/lock.cjs`:1-88 · `agent/lib.cjs`:4-5,76-85,88-95,97-98,101-102,104-119,121-138,140-142,144-154,156-160,162-171,174-175 · `agent/core/approvals.cjs`:17-21
- **Regressietests** (`tests/remediation-core.test.cjs`): “CORE-01 a review by another process does not overwrite a newer analysis”; “CORE-01 parallel processes approving different proposals lose no approval”; “CORE-01 opposite final choices from parallel processes leave exactly one decision”; “CORE-01 repeating the same choice is idempotent”; “CORE-01 a process killed while holding the lock does not block the next one”; “CORE-01 a leftover lock with our own PID (container restart) or no content is recovered”; “CORE-01 analysis writes and approvals running at the same time both survive”; “CORE-01 a process killed while writing leaves valid state that the next process can change”
- **Commando:** `node --test tests/remediation-core.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `0b4073bf03b1e25552784ac1ede627a4160b1389`
- **Restrisico:** Lock werkt per machine; niet op een netwerkschijf getest.

### CORE-02 — Auditlog kan zijn eigen hashketen verbreken

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/core/audit.cjs, regels 11–25
- **Oorzaak:** Vorige hash en toevoegen niet onder één lock.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/core-before.txt
- **Oplossing:** Toevoegen en verifiëren onder lock; keten over rotatie heen.
- **Gewijzigd:** `agent/core/audit.cjs`:3,7,10-15,17-18,20-31,34,36-48
- **Regressietests** (`tests/remediation-core.test.cjs`): “CORE-02 parallel writers keep one intact audit chain”; “CORE-02 two instances taking turns keep the chain intact”; “CORE-02 verification covers the rotated file and detects removed or changed lines”; “CORE-02 a half written last line is reported and does not swallow the next record”
- **Commando:** `node --test tests/remediation-core.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `0b4073bf03b1e25552784ac1ede627a4160b1389`
- **Restrisico:** Een hashketen beschermt niet tegen wie de hele opslag herschrijft.

### CORE-03 — Onvoldoende validatie van opslag

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/core/store.cjs, regels 22–30; agent/lib.cjs, regels 77–95
- **Oorzaak:** Onvolledige opslag werd niet herkend.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/core-before.txt
- **Oplossing:** Schema- en typecontrole; origineel bewaard als .invalid/.corrupt; onbekend schema geweigerd.
- **Gewijzigd:** `agent/core/store.cjs`:2,5,12,25-32,40-77 · `agent/lib.cjs`:4-5,76-85,88-95,97-98,101-102,104-119,121-138,140-142,144-154,156-160,162-171,174-175
- **Regressietests** (`tests/remediation-core.test.cjs`): “CORE-03 state with only a schema number is completed, with the original preserved”; “CORE-03 wrong field types are repaired by the service without losing the valid parts”; “CORE-03 an unknown future schema is never overwritten”; “CORE-03 history with a schema number only does not stay broken”
- **Commando:** `node --test tests/remediation-core.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `0b4073bf03b1e25552784ac1ede627a4160b1389`
- **Restrisico:** Herstel begint met een lege waarde voor het beschadigde deel; het origineel moet handmatig worden teruggezet.

### ENERGY-01 — Verouderde prijsgegevens

- **Ernst:** HOOG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/lib.cjs, regel 224; agent/energy/prices.cjs, regels 18–26
- **Oorzaak:** Ouderdom van de prijssensor werd niet gecontroleerd.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/energy-a-before.txt
- **Oplossing:** Status uncertain_prices na 120 minuten; bron en tijdstip bij het advies.
- **Gewijzigd:** `agent/energy/prices.cjs`:28-40 · `agent/energy/charging.cjs`:5,9,12-19,28-29,44,46
- **Regressietests** (`tests/remediation-energy.test.cjs`): “ENERGY-01 an unavailable or unknown price sensor gives no charging advice despite old forecast attributes”; “ENERGY-01 missing, old or future price timestamps give no advice; an hourly tariff stays valid longer”
- **Commando:** `node --test tests/remediation-energy.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `2875cb3e43849a2483a031149d0996d31e0e42e9`
- **Restrisico:** Grens van 120 minuten past niet bij iedere prijsintegratie.

### ENERGY-02 — Negatieve en dalende dagkosten verdwijnen

- **Ernst:** HOOG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/energy/history.cjs, regels 32–35
- **Oorzaak:** Dagwaarden konden alleen oplopen.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/energy-a-before.txt
- **Oplossing:** Nieuwste meting wint; kosten mogen dalen en negatief zijn.
- **Gewijzigd:** `agent/energy/history.cjs`:9,11-13,22,30-32,42,44,46-50,53-62
- **Regressietests** (`tests/remediation-energy.test.cjs`): “ENERGY-02 the last valid cost wins: falling and negative day costs are kept”; “ENERGY-02 an older measurement never overwrites a newer one and belongs to its own day”; “ENERGY-02 physical counters reject negative values and mid-day drops, but accept a late midnight reset”; “ENERGY-02 existing day values are not rewritten on load”
- **Commando:** `node --test tests/remediation-energy.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `2875cb3e43849a2483a031149d0996d31e0e42e9`
- **Restrisico:** Eerder opgeslagen dagwaarden worden niet herschreven.

### ENERGY-03 — Historische datagaten

- **Ernst:** HOOG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/energy/backfill.cjs, regels 6–14
- **Oorzaak:** Laatste waarde werd onbeperkt doorgetrokken over gaten.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/energy-a-before.txt
- **Oplossing:** Alleen aanhouden zolang andere reeksen bewijzen dat de recorder liep; herkomst opgeslagen.
- **Gewijzigd:** `agent/energy/backfill.cjs`:6-16,18-24,35-37,43
- **Regressietests** (`tests/remediation-energy.test.cjs`): “ENERGY-03 one power measurement followed by twelve silent hours is not twelve hours of consumption”; “ENERGY-03 a constant value is kept while the recorder is demonstrably alive, and unknown ends it”; “ENERGY-03 a gap in all series stays unknown and live measurements are never overwritten”; “ENERGY-03 a value is not carried across day chunks without data”
- **Commando:** `node --test tests/remediation-energy.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `2875cb3e43849a2483a031149d0996d31e0e42e9`
- **Restrisico:** Bij één enkele reeks is een gat niet van een stabiele waarde te onderscheiden.

### ENERGY-04 — Gedeeltelijke laadslots en zonnestroom

- **Ernst:** HOOG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/planning.cjs, regels 31–45; agent/energy/charging.cjs, regels 9–16
- **Oorzaak:** Deelslot telde als vol blok, ook voor zon.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/energy-a-before.txt
- **Oplossing:** Werkelijke laadminuten in blokken, schema en zonberekening.
- **Gewijzigd:** `agent/energy/charging.cjs`:5,9,12-19,28-29,44,46 · `agent/planning.cjs`:39-41,44
- **Regressietests** (`tests/remediation-energy.test.cjs`): “ENERGY-04 a partial slot reports its real charging time and only the solar of that time”; “ENERGY-04 energy is conserved across grid, solar, losses and battery for 30 and 40 kWh”; “ENERGY-04 quarter slots and a block ending in a partial slot give consistent times”; “ENERGY-04 the greedy choice matches an exhaustive search for small cases”
- **Commando:** `node --test tests/remediation-energy.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `2875cb3e43849a2483a031149d0996d31e0e42e9`
- **Restrisico:** Zonverwachting blijft historie, geen weersvoorspelling.

### ENERGY-09 — Vervangen voorstellen kunnen worden goedgekeurd

- **Ernst:** HOOG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/core/approvals.cjs, regels 12–20
- **Oorzaak:** Goedkeuring niet gebonden aan de getoonde versie.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/energy-a-before.txt
- **Oplossing:** Versiehash, vervangen/verlopen geweigerd, browser moet versie meesturen.
- **Gewijzigd:** `agent/core/approvals.cjs`:3,5-6,11,16,20-21,26-27,29,33 · `agent/status-server.cjs`:5,13,30,36-39 · `agent/ui.cjs`:30,40,42,44-49,81
- **Regressietests** (`tests/remediation-energy.test.cjs`): “ENERGY-09 a replaced, expired or changed proposal cannot be approved”; “ENERGY-09 a stale browser screen gets a clear refusal and the current version is accepted”
- **Commando:** `node --test tests/remediation-energy.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `2875cb3e43849a2483a031149d0996d31e0e42e9`
- **Restrisico:** CLI-goedkeuring zonder versie keurt de actuele versie goed.

### ENERGY-10 — Home Assistant-token en transportbeveiliging

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/lib.cjs, regels 140–168; energy_agent_app/start.cjs, regels 8–19
- **Oorzaak:** Redirects gevolgd en doel-URL niet beperkt.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/energy-a-before.txt
- **Oplossing:** Alleen GET, redirect manual, HTTP alleen naar lokale adressen, foutmeldingen geschoond.
- **Gewijzigd:** `agent/lib.cjs`:20-32,54,65,176,180,190-191,193-215,218,221,226,229
- **Regressietests** (`tests/remediation-energy.test.cjs`): “ENERGY-10 only safe Home Assistant addresses are accepted”; “ENERGY-10 the token is never sent to a redirect target and only GET is used”; “ENERGY-10 a malformed token or a chatty server error never puts the token in a message”; “ENERGY-10 cross-site browser requests are refused and approvals stay off by default”; “ENERGY-10 the packaged app writes no token to disk”
- **Commando:** `node --test tests/remediation-energy.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `2875cb3e43849a2483a031149d0996d31e0e42e9`
- **Restrisico:** Het HA-token zelf is niet alleen-lezen te maken; DNS van een toegestane lokale naam wordt vertrouwd.

### PITMASTER-01 — Oude meting kan bereikt temperatuurdoel melden

- **Ernst:** HOOG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/pitmaster/agent.mjs, regels 74–79; agent/pitmaster/assess.mjs, regels 59–62
- **Oorzaak:** Actuele meting niet tegen de starttijd gecontroleerd.
- **Reproductie vóór herstel:** falende test(s), bbq_planner_card: docs/agents-evidence/pitmaster-before.txt
- **Oplossing:** Alleen waarden die na de start zijn ontstaan, ook voor handmetingen.
- **Gewijzigd:** `agent/pitmaster/assess.mjs`:30-40,42-53,56-57,60-64,66-81,92-94 · `agent/pitmaster/agent.mjs`:5,53-54,62-64,66,70-72,75-77,79-94,97-98,110-121
- **Regressietests** (`tests/pitmaster-herstel.mjs`): “PITMASTER-01 meting van vóór de start meldt geen bereikt doel”; “PITMASTER-01 herhaald gemelde oude waarde telt niet; een nieuwe meting na de start wel”; “PITMASTER-01 oude handmatige invoer en ontbrekende starttijd geven niets”
- **Commando:** `node tests/pitmaster-herstel.mjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `12972350b32c203c7fcb95f7c1f5449a4f05cc08`
- **Restrisico:** Na een herstart van HA krijgt een oude waarde een nieuw tijdstip; dat is niet te onderscheiden.

### PITMASTER-02 — Temperatuureenheid wordt niet gecontroleerd

- **Ernst:** HOOG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/pitmaster/assess.mjs, regels 36–43
- **Oorzaak:** Eenheid van de sensor genegeerd.
- **Reproductie vóór herstel:** falende test(s), bbq_planner_card: docs/agents-evidence/pitmaster-before.txt
- **Oplossing:** °C accepteren, °F omrekenen, anders geen waarde; grens na omrekenen.
- **Gewijzigd:** `agent/pitmaster/assess.mjs`:30-40,42-53,56-57,60-64,66-81,92-94 · `agent/pitmaster/agent.mjs`:5,53-54,62-64,66,70-72,75-77,79-94,97-98,110-121
- **Regressietests** (`tests/pitmaster-herstel.mjs`): “PITMASTER-02 Fahrenheit wordt omgerekend; zonder of met onbekende eenheid geen waarde”; “PITMASTER-02 eenhedenverwisseling meldt geen bereikt doel en een reeks blijft in °C”
- **Commando:** `node tests/pitmaster-herstel.mjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `12972350b32c203c7fcb95f7c1f5449a4f05cc08`
- **Restrisico:** De BBQ-app zelf controleert de eenheid niet (vervolgpunt).

### PITMASTER-03 — Oude actieve sessies blijven gevolgd worden

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/pitmaster/assess.mjs, regels 30–33
- **Oorzaak:** Alleen een grens van 36 uur.
- **Reproductie vóór herstel:** falende test(s), bbq_planner_card: docs/agents-evidence/pitmaster-before.txt
- **Oplossing:** Afgesloten sessie, verlopen serveerdag, ruime overschrijding, temperatuurval.
- **Gewijzigd:** `agent/pitmaster/assess.mjs`:30-40,42-53,56-57,60-64,66-81,92-94 · `agent/pitmaster/agent.mjs`:5,53-54,62-64,66,70-72,75-77,79-94,97-98,110-121
- **Regressietests** (`tests/pitmaster-herstel.mjs`): “PITMASTER-03 lange bereiding blijft gevolgd; verlaten of afgeronde sessies niet”; “PITMASTER-03 probe in een ander stuk na afloop of een plotse val: geen koppeling aan de oude bereiding”; “PITMASTER-03 een nieuwe sessie met dezelfde probe begint een nieuwe reeks, ook na herstart”
- **Commando:** `node tests/pitmaster-herstel.mjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `12972350b32c203c7fcb95f7c1f5449a4f05cc08`
- **Restrisico:** Grenzen zijn vuistregels; een vergeten sessie binnen de grens wordt nog gevolgd.

### PITMASTER-04 — Vermenging van meetreeksen bij thermometerwissel

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/pitmaster/agent.mjs, regels 69–79
- **Oorzaak:** Reeks niet gebonden aan thermometer.
- **Reproductie vóór herstel:** falende test(s), bbq_planner_card: docs/agents-evidence/pitmaster-before.txt
- **Oplossing:** Reeks per sessie, start en thermometer; melding na wissel.
- **Gewijzigd:** `agent/pitmaster/agent.mjs`:5,53-54,62-64,66,70-72,75-77,79-94,97-98,110-121
- **Regressietests** (`tests/pitmaster-herstel.mjs`): “PITMASTER-04 thermometerwissel: aparte reeksen en zichtbare melding”; “PITMASTER-04 twee gerechten op één probe en een ontbrekende probe geven geen waarde”
- **Commando:** `node tests/pitmaster-herstel.mjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `12972350b32c203c7fcb95f7c1f5449a4f05cc08`
- **Restrisico:** Verplaatsen van dezelfde probe wordt alleen aan een temperatuurval herkend.

### PITMASTER-05 — ETA-pariteit tussen app en agent niet aangetoond

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/pitmaster/assess.mjs, regels 46–55
- **Oorzaak:** Agent gaf geen omgevingstemperatuur en fasedoelen door.
- **Reproductie vóór herstel:** falende test(s), bbq_planner_card: docs/agents-evidence/pitmaster-before.txt
- **Oplossing:** Zelfde invoer als de app; pariteitstest tegen de app-broncode.
- **Gewijzigd:** `agent/pitmaster/assess.mjs`:30-40,42-53,56-57,60-64,66-81,92-94 · `agent/pitmaster/agent.mjs`:5,53-54,62-64,66,70-72,75-77,79-94,97-98,110-121
- **Regressietests** (`tests/pitmaster-herstel.mjs`): “PITMASTER-05 zelfde ETA als de app: ”; “PITMASTER-05 ontbrekende, verouderde en zomertijdgevallen”
- **Commando:** `node tests/pitmaster-herstel.mjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `12972350b32c203c7fcb95f7c1f5449a4f05cc08`
- **Restrisico:** Geen MEATER-ETA of reviewhistorie in de agent; bij korte meetreeksen kan het verschillen.

### QUALITY-02 — Onterecht GO bij onvolledige testresultaten

- **Ernst:** HOOG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/quality/verdict.cjs, regels 4–26
- **Oorzaak:** Exitcode 0 en één regel samenvatting volstonden.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/quality-before.txt
- **Oplossing:** Complete, kloppende totalen; skips alleen tot het toegestane aantal.
- **Gewijzigd:** `agent/quality/verdict.cjs`:4-5,7-15,17-23,28,31-40,49-51 · `agent/quality/agent.cjs`:11-12,40-42,100-103,105,107-108,116-125,129-130,133,140,148,161 · `agent/quality/config.example.json`:13
- **Regressietests** (`tests/remediation-quality.test.cjs`): “QUALITY-02 only a complete and consistent summary can pass”; “QUALITY-02 skips are only accepted up to the number the owner allows”
- **Commando:** `node --test tests/remediation-quality.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `bebc2e844d06e24d179f58eacd21b33984a4abe8`
- **Restrisico:** Geteste code kan haar eigen uitvoer vervalsen; GO is geen vertrouwen in de code.

### QUALITY-03 — Verouderd GO-oordeel na omgevingswijziging

- **Ernst:** HOOG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/quality/agent.cjs, regels 79–85
- **Oorzaak:** Hergebruik op commit en commando’s alleen.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/quality-before.txt
- **Oplossing:** Vingerafdruk met regels, omgeving en image-digest; op de host nooit hergebruik.
- **Gewijzigd:** `agent/quality/agent.cjs`:11-12,40-42,100-103,105,107-108,116-125,129-130,133,140,148,161 · `agent/quality/verdict.cjs`:4-5,7-15,17-23,28,31-40,49-51
- **Regressietests** (`tests/remediation-quality.test.cjs`): “QUALITY-03 a verdict is only reused for the same pinned environment”
- **Commando:** `node --test tests/remediation-quality.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `bebc2e844d06e24d179f58eacd21b33984a4abe8`
- **Restrisico:** Netwerk- of tijdafhankelijke tests blijven niet reproduceerbaar.

### QUALITY-04 — Hertests gebruiken geen schone checkout

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/quality/agent.cjs, regels 84 en 96–106
- **Oorzaak:** Herhaling gebruikte dezelfde werkmap.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/quality-before.txt
- **Oplossing:** Iedere poging een kopie van de gecontroleerde schone checkout.
- **Gewijzigd:** `agent/quality/agent.cjs`:11-12,40-42,100-103,105,107-108,116-125,129-130,133,140,148,161
- **Regressietests** (`tests/remediation-quality.test.cjs`): “QUALITY-04 a retry starts from the same clean checkout”; “QUALITY-04 a genuinely flaky test is still flaky; a tampered source makes the retry invalid”
- **Commando:** `node --test tests/remediation-quality.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `bebc2e844d06e24d179f58eacd21b33984a4abe8`
- **Restrisico:** Kopiëren kost tijd bij grote repositories.

### QUALITY-05 — Beperkte filtering van geheimen

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/quality/process.cjs, regels 18–19
- **Oorzaak:** Beperkte patronen; besturingstekens bleven.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/quality-before.txt
- **Oplossing:** Meer patronen, eigen omgevingsgeheimen, besturingstekens weg, uitvoer begrensd.
- **Gewijzigd:** `agent/quality/process.cjs`:18-32,40-42,47-48 · `agent/quality/agent.cjs`:11-12,40-42,100-103,105,107-108,116-125,129-130,133,140,148,161
- **Regressietests** (`tests/remediation-quality.test.cjs`): “QUALITY-05 known and recognisable secrets are removed from output, errors and evidence”; “QUALITY-05 terminal control characters are stripped and output stays bounded”
- **Commando:** `node --test tests/remediation-quality.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `bebc2e844d06e24d179f58eacd21b33984a4abe8`
- **Restrisico:** Onbekende geheimen en persoonsgegevens worden niet gegarandeerd herkend.

### ENERGY-05 — Maandprognose onderschat resterende kosten

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/energy/forecast.cjs, regels 18–25
- **Oorzaak:** Rest van vandaag ontbrak; gas op hele dagen.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/finance-before.txt
- **Oplossing:** Verstreken tijd, ondergrens in de eerste drie dagen, vaste kosten niet dubbel.
- **Gewijzigd:** `agent/energy/forecast.cjs`:5-8,10-15,21,26,28-33,35-39,41,44,47-53,58-62 · `agent/planning.cjs`:8,13-15 · `agent/lib.cjs`:12,86-88,264,294 · `energy_agent_app/start.cjs`:14-15
- **Regressietests** (`tests/remediation-finance.test.cjs`): “ENERGY-05 the rest of today counts: 00:01 and 23:59 differ by about one day”; “ENERGY-05 gas is extrapolated over elapsed time and not from the first hours of a month”; “ENERGY-05 month lengths, leap February, negative costs, missing gas and fixed costs are explicit”; “ENERGY-05 fixed costs are not counted twice and the linear indication uses elapsed time”
- **Commando:** `node --test tests/remediation-finance.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `c52a8c573b99cc3a4a1650d1e12549911fe978b2`
- **Restrisico:** Geen seizoens- of weercorrectie; geen jaarverwachting.

### ENERGY-06 — Prognose-evaluatie vergelijkt verschillende kostencomponenten

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/energy/forecast.cjs, regels 28–36
- **Oorzaak:** Realisatie bevatte andere kostendelen dan de prognose.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/finance-before.txt
- **Oplossing:** Kostendelen vastgelegd; alleen vergelijken bij complete maandstand.
- **Gewijzigd:** `agent/energy/forecast.cjs`:5-8,10-15,21,26,28-33,35-39,41,44,47-53,58-62
- **Regressietests** (`tests/remediation-finance.test.cjs`): “ENERGY-06 forecast and realisation are compared on the same components”; “ENERGY-06 incomplete realisations give no accuracy figure, also after a restart”
- **Commando:** `node --test tests/remediation-finance.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `c52a8c573b99cc3a4a1650d1e12549911fe978b2`
- **Restrisico:** Oude prognoses zonder kostendelen krijgen geen nauwkeurigheidscijfer.

### ENERGY-07 — Zomertijd en prijsdekking

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/energy/time.cjs, regels 10–25; agent/energy/charging.cjs, regel 41
- **Oorzaak:** Dubbele uur niet behandeld; interne gaten telden als gedekt.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/finance-before.txt
- **Oplossing:** Eerstvolgende geldige moment; gaten gemeld; slotduur per dag.
- **Gewijzigd:** `agent/energy/time.cjs`:10-11,14-15,17,25-27 · `agent/energy/prices.cjs`:4,6-8,11,13,17,21-43,45,47-51 · `agent/energy/charging.cjs`:33-36,50
- **Regressietests** (`tests/remediation-finance.test.cjs`): “ENERGY-07 spring and autumn: nonexistent and doubled clock times”; “ENERGY-07 a gap inside the window means coverage is not complete”; “ENERGY-07 quarter, half-hour and hour prices keep their length despite odd or duplicate records”
- **Commando:** `node --test tests/remediation-finance.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `c52a8c573b99cc3a4a1650d1e12549911fe978b2`
- **Restrisico:** Prijsbronnen buiten het kwartierraster worden genegeerd.

### ENERGY-08 — Standaard maanddoel €250

- **Ernst:** LAAG · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** energy_agent_app/config.yaml, regel 22; energy_agent_app/start.cjs, regel 14
- **Oorzaak:** App-standaard was 250, runtime 200.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/finance-before.txt
- **Oplossing:** Overal 200; eigen waarde blijft.
- **Gewijzigd:** `energy_agent_app/config.yaml`:22,31-32 · `energy_agent_app/start.cjs`:14-15
- **Regressietests** (`tests/remediation-finance.test.cjs`): “ENERGY-08 the default monthly goal is 200 everywhere and an explicit choice is kept”
- **Commando:** `node --test tests/remediation-finance.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `c52a8c573b99cc3a4a1650d1e12549911fe978b2`
- **Restrisico:** Een installatie die de oude standaard 250 opsloeg, houdt 250.

### PRODUCT-01 — Privérepositorygegevens worden lokaal opgeslagen

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/product/agent.cjs, regels 39–59; agent/product/report.cjs, regels 48–52
- **Oorzaak:** Privégegevens opgehaald en bewaard ook als ze niet getoond werden.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/product-before.txt
- **Oplossing:** Na de eerste aanvraag stoppen; niets opslaan; expliciete purge-private.
- **Gewijzigd:** `agent/product/github.cjs`:4,13-18,22-37,40-42,44,48-49,53,55-56 · `agent/product/agent.cjs`:10,21-22,25,28,31-36,42-52,54-57,59-79,81-82,84-88,90,98,100,103-117 · `agent/product/report.cjs`:6-7,10,13-15,46-48,54,57-58,65,69-71,74-75,78,81 · `agent/product/run.cjs`:10,16-19
- **Regressietests** (`tests/remediation-product.test.cjs`): “PRODUCT-01 a private or unknown repository is not read further, reported or stored”; “PRODUCT-01 after public becomes private, stored data is not used and can be purged on request”; “PRODUCT-01 includePrivate true reports the private repository”
- **Commando:** `node --test tests/remediation-product.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `107e8ae068dddd3da92d952e12dbb511a6c3ae1d`
- **Restrisico:** Oude rapportbestanden en opslag blijven tot de eigenaar ze opruimt.

### PRODUCT-02 — Onvertrouwde GitHub-tekst

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/product/report.cjs, regels 5–10
- **Oorzaak:** Onzichtbare tekens en autolinks bleven; geen bronmarkering.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/product-before.txt
- **Oplossing:** Opschonen en tussen «» als brontekst.
- **Gewijzigd:** `agent/product/report.cjs`:6-7,10,13-15,46-48,54,57-58,65,69-71,74-75,78,81
- **Regressietests** (`tests/remediation-product.test.cjs`): “PRODUCT-02 GitHub text is marked as source text and cannot format or address anyone”
- **Commando:** `node --test tests/remediation-product.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `107e8ae068dddd3da92d952e12dbb511a6c3ae1d`
- **Restrisico:** Voorkomt geen prompt-injectie bij een AI-lezer.

### PRODUCT-03 — Onvolledige GitHub-resultaten

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/product/github.cjs, regels 20–25; agent/product/report.cjs, regels 42–44
- **Oorzaak:** Eén pagina; status van de bewegende branch.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/product-before.txt
- **Oplossing:** Paginering met bovengrens, onvolledigheid gemeld, status op de commit, limiet met hersteltijd.
- **Gewijzigd:** `agent/product/github.cjs`:4,13-18,22-37,40-42,44,48-49,53,55-56 · `agent/product/report.cjs`:6-7,10,13-15,46-48,54,57-58,65,69-71,74-75,78,81
- **Regressietests** (`tests/remediation-product.test.cjs`): “PRODUCT-03 all pages are read and status text belongs to the checked commit”; “PRODUCT-03 an incomplete list is reported as such and never as closed pull requests”; “PRODUCT-03 a rate limit is shown with its reset time and waited for, also after a restart”
- **Commando:** `node --test tests/remediation-product.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `107e8ae068dddd3da92d952e12dbb511a6c3ae1d`
- **Restrisico:** Boven 1000 open PR’s blijft de lijst onvolledig.

### PRODUCT-04 — Onvoldoende retry bij gedeeltelijke uitval

- **Ernst:** MIDDEL · **Status:** REVIEW_READY · **Onafhankelijke review:** nog niet uitgevoerd
- **Oorspronkelijke locatie:** agent/product/agent.cjs, regels 30 en 58–61
- **Oorzaak:** Geen herstel per repository.
- **Reproductie vóór herstel:** falende test(s), evidence/remediation/product-before.txt
- **Oplossing:** Twee herhalingen, wachttijd tot 24 uur, laatste goede gegevens met leeftijd.
- **Gewijzigd:** `agent/product/agent.cjs`:10,21-22,25,28,31-36,42-52,54-57,59-79,81-82,84-88,90,98,100,103-117 · `agent/product/report.cjs`:6-7,10,13-15,46-48,54,57-58,65,69-71,74-75,78,81
- **Regressietests** (`tests/remediation-product.test.cjs`): “PRODUCT-04 an offline repository keeps its last good data with its age, is retried with backoff and recovers”
- **Commando:** `node --test tests/remediation-product.test.cjs` · **Resultaat na herstel:** geslaagd
- **Commit:** `107e8ae068dddd3da92d952e12dbb511a6c3ae1d`
- **Restrisico:** Zonder ingeplande host gebeurt de herhaling alleen bij handmatig draaien.

## Tweede herstelronde (na herreview)

De secties hierboven beschrijven ronde 1; hun status is vervangen door de tabel. Van de acht geverifieerde oplossingen is in ronde 2 wel omliggende code gewijzigd bij ENERGY-02 (validatie van historie), PRODUCT-02 (rapportfilter), PRODUCT-03 (doorverwijzingen) en QUALITY-03 (vingerafdruk is nu een hash, regelversie 3); hun tests slagen.

Reproductie vóór herstel: `evidence/herstel2/*-before.txt` (Pitmaster: `bbq_planner_card` `docs/agents-evidence/`). Alle nieuwe tests faalden op de oude code, behalve twee bewakingstests (verzonnen testtekst bij QUALITY-02 en overname van oude Pitmaster-opslag).

### QUALITY-01 (ronde 2)

- **Ernst:** BLOCKER · **Status:** OPEN — code aangevuld, isolatie BLOCKED · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Proef vereist exitcode 0 zonder timeout en precies één rapport; mislukte opruiming stopt de ronde; `tests.run` is effect `code_execution` met toestemming op de uitvoeringsgrens.
- **Tests:** `tests/herstel2-uitvoering.test.cjs`
- **Commit:** `b2e99d79134c5cba87fc34ae6822cc080b5966ca`
- **Restrisico:** Echte container- of VM-isolatie niet bewezen: **bevinding blijft open** (TestLab).

### CORE-01 (ronde 2)

- **Ernst:** HOOG · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Levende eigenaar wordt nooit op leeftijd verdrongen; procesidentiteit (Linux starttick, elders starttijd) herkent hergebruikte PID’s; overname per lock-token.
- **Tests:** `tests/herstel2-opslag.test.cjs`
- **Commit:** `b2e99d79134c5cba87fc34ae6822cc080b5966ca`
- **Restrisico:** Is de identiteit niet te bepalen, dan stoppen wachtenden met `ELOCKED`; de melding noemt het lockbestand.

### CORE-02 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Toevoegen en roteren onder dezelfde lock, met eigendomscontrole vóór schrijven.
- **Tests:** `tests/herstel2-opslag.test.cjs`
- **Commit:** `b2e99d79134c5cba87fc34ae6822cc080b5966ca`
- **Restrisico:** Geen.

### CORE-03 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Geneste velden gevalideerd voor historie, agent-, product- en quality-opslag; origineel bewaard.
- **Tests:** `tests/herstel2-opslag.test.cjs`
- **Commit:** `b2e99d79134c5cba87fc34ae6822cc080b5966ca`
- **Restrisico:** Ongeldige onderdelen vallen uit de werkdata; het origineel blijft als `.invalid-*`.

### ENERGY-01 (ronde 2)

- **Ernst:** HOOG · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Publicatie- en geldigheidstijd van de prijsverwachting; zonder die informatie is het advies zichtbaar onzeker.
- **Tests:** `tests/herstel2-energy.test.cjs`
- **Commit:** `eb80d2b6ab3b171b9d49c3c6e185ca6a95127ec3`
- **Restrisico:** Welke attributen de echte prijssensor meldt is niet gecontroleerd.

### ENERGY-03 (ronde 2)

- **Ernst:** HOOG · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Aangehouden recorderwaarden tellen standaard niet mee voor verbruik (prijs wel).
- **Tests:** `tests/herstel2-energy.test.cjs`
- **Commit:** `eb80d2b6ab3b171b9d49c3c6e185ca6a95127ec3`
- **Restrisico:** Na een recorderimport zijn er minder bruikbare uren, ook bij werkelijk constante waarden.

### ENERGY-05 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Marge niet-negatief; ondergrens ≤ prognose ≤ bovengrens, ook negatief.
- **Tests:** `tests/herstel2-energy.test.cjs`
- **Commit:** `eb80d2b6ab3b171b9d49c3c6e185ca6a95127ec3`
- **Restrisico:** Geen.

### ENERGY-06 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Compleet alleen met een stand in het laatste kwartier; anders `partial` met tussenstand en tijdstip.
- **Tests:** `tests/herstel2-energy.test.cjs`
- **Commit:** `eb80d2b6ab3b171b9d49c3c6e185ca6a95127ec3`
- **Restrisico:** Een sensor die minder vaak meldt, levert nooit een complete maand.

### ENERGY-07 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Vakduur uit eindtijd of duur van de bron; afgeleide vakken langer dan een kwartier geven geen volledigheidsclaim.
- **Tests:** `tests/herstel2-energy.test.cjs`
- **Commit:** `eb80d2b6ab3b171b9d49c3c6e185ca6a95127ec3`
- **Restrisico:** Uurprijzen zonder eindtijd heten niet meer volledig. Twee bestaande fixtures kregen daarom een eindtijd.

### ENERGY-09 (ronde 2)

- **Ernst:** HOOG · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Voorstelversie verplicht in de gedeelde functie (ook CLI); antwoord noemt `validity` actueel, verlopen of vervangen.
- **Tests:** `tests/herstel2-energy.test.cjs`
- **Commit:** `eb80d2b6ab3b171b9d49c3c6e185ca6a95127ec3`
- **Restrisico:** CLI-aanroep wijzigt: `review <config> <id> <keuze> <versie>`.

### ENERGY-10 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** HTTP controleert het adres van de werkelijke verbinding; geen doorverwijzingen.
- **Tests:** `tests/herstel2-energy.test.cjs`
- **Commit:** `eb80d2b6ab3b171b9d49c3c6e185ca6a95127ec3`
- **Restrisico:** Een ander apparaat in het eigen netwerk dat de naam kaapt, wordt hiermee niet herkend. `allowInsecureHosts` staat geen openbaar adres meer toe.

### PITMASTER-01 (ronde 2)

- **Ernst:** HOOG · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Alleen `last_changed` na de start telt; `assessDish()` controleert dit zelf.
- **Tests:** `tests/pitmaster-herstel2.mjs` (bbq_planner_card)
- **Commit:** `d55da207b41269f5cd574261f44048373133421e`
- **Restrisico:** Een ongewijzigde temperatuur na de start geeft tot de eerste verandering geen waarde.

### PITMASTER-03 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Inactieve sessie niet gevolgd; overschrijding = onzeker zonder advies; onderbroken reeks herleeft niet.
- **Tests:** `tests/pitmaster-herstel2.mjs` (bbq_planner_card)
- **Commit:** `d55da207b41269f5cd574261f44048373133421e`
- **Restrisico:** Eén foutieve lage meting onderbreekt tot opnieuw koppelen.

### PITMASTER-04 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Iedere nieuwe koppeling begint een nieuwe reeks; oude reeksen apart.
- **Tests:** `tests/pitmaster-herstel2.mjs` (bbq_planner_card)
- **Commit:** `d55da207b41269f5cd574261f44048373133421e`
- **Restrisico:** Heen-en-terug wisselen terwijl de agent niet draait is niet te zien.

### PITMASTER-05 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Integratietest: echte kaart en app naast de agent op dezelfde ruwe toestanden; verschillen vastgelegd.
- **Tests:** `tests/pitmaster-app-integratie.mjs` (bbq_planner_card)
- **Commit:** `d55da207b41269f5cd574261f44048373133421e`
- **Restrisico:** **App-gebrek:** de kaart stuurt de eenheid niet door; °F wordt als °C gelezen. Niet in deze PR hersteld. Test niet in CI.

### QUALITY-02 (ronde 2)

- **Ernst:** HOOG · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Alleen gehele, unieke totalen; bij `node --test` een eigen reporter met eenmalig kenmerk; `requiredTests`.
- **Tests:** `tests/herstel2-quality-product.test.cjs`
- **Commit:** `a0b42f2679a687c9c81ec2e1431e371dbfb9284c`
- **Restrisico:** Een test-GO is geen beveiligingsbewijs. Andere testprogramma’s houden de tekstsamenvatting.

### QUALITY-05 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Geheimen in argumenten geweigerd; alle opslag opgeschoond; configuratie als hash; oude opslag alsnog opgeschoond.
- **Tests:** `tests/herstel2-quality-product.test.cjs`
- **Commit:** `a0b42f2679a687c9c81ec2e1431e371dbfb9284c`
- **Restrisico:** Alleen herkenbare of aan de agent bekende geheimen worden gevonden.

### PRODUCT-01 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Laatst bekende zichtbaarheid gaat voor in rapport, status en momentopnamen.
- **Tests:** `tests/herstel2-quality-product.test.cjs`
- **Commit:** `a0b42f2679a687c9c81ec2e1431e371dbfb9284c`
- **Restrisico:** Eerder opgeslagen gegevens blijven tot `purge-private` (D16).

### PRODUCT-04 (ronde 2)

- **Ernst:** MIDDEL · **Status:** REVIEW_READY (tweede ronde) · **Onafhankelijke verificatie:** nog niet
- **Oplossing:** Gedeeltelijk resultaat = gedegradeerd met begrensde herhaling, ook na herstart. Extra: doorverwijzingen alleen binnen de GitHub-API.
- **Tests:** `tests/herstel2-quality-product.test.cjs`
- **Commit:** `a0b42f2679a687c9c81ec2e1431e371dbfb9284c`
- **Restrisico:** Geen.

## Nachtreview 1 (14-12, 01:00) en derde ronde

Uitslag: 11 nieuw statisch VERIFIED (samen met de eerdere 8: 19 van 27), 7 CHANGES_REQUESTED, CORE-03 niet volledig beoordeeld. Bron: issue #116. Testen: `tests/herstel3.test.cjs` (vóór 0/8, `evidence/herstel3/`) en `bbq_planner_card` `tests/pitmaster-herstel3.mjs` (vóór 0/3).

- **ENERGY-06:** een afgelopen maand is nooit `complete`: `estimated_final` (stand in het laatste kwartier) of `partial`; gewijzigde definitie van vaste kosten = `not_comparable`.
- **ENERGY-09:** `reviewState` geeft eerst vervangen/verlopen; de oude keuze staat apart in `choice`.
- **CORE-03:** ook `latest` gevalideerd. Gevalideerde opslag: agent-toestand (observaties, voorstellen, beoordelingen, uitkomsten, geheugen, latest), historie, Product-toestand, Quality-toestand. Het auditlog (JSONL) wordt per regel gelezen; onleesbare regels blijven staan.
- **QUALITY-01:** een beoordeling tegelijk per worker; de proef vergelijkt de ingestelde limieten en gebruiker. Plan voor de echte proef: `TESTLAB_QUALITY.md`.
- **PRODUCT-01 (aanvullend risico):** de zichtbaarheid gaat mee met een fout ná de privacycontrole.
- **PITMASTER-01/03/04/05:** zie `bbq_planner_card` PR #75.


## Nachtreview 2 (14-12, 04:00) en vierde ronde

Uitslag van de reviewer (issue #116): **24 van 27 statisch VERIFIED** (alleen voor de genoemde scenario's; de oudere 19 niet allemaal opnieuw beoordeeld), 3 CHANGES_REQUESTED: CORE-03, QUALITY-01, PITMASTER-05. Geen onafhankelijk uitgevoerde tests, geen geverifieerde CI. Geen runtime-vrijgave; Energy NO-GO productie, Quality NO-GO onbeheerd, Pitmaster NO-GO merge.

| ID | Reviewerseis | Gedaan (vierde ronde) | Bewijs |
| --- | --- | --- | --- |
| CORE-03 | Geneste velden valideren; `complete:true, components:123` en een beschadigde Product-momentopname; origineel bewaren | `forecastEntry`/`forecastMonthKey` (forecast.cjs), `agentOk`, `outcomeOk` (lib.cjs), Product: momentopname, `pulls` als gehele getallen, `data.head/pulls/status/release` getypeerd; Quality-runs al gevalideerd; beschadigde delen vervallen, origineel als `.invalid-<tijd>`, toekomstig schema onaangeroerd | `tests/herstel4.test.cjs` — 5 van 8 faalden vóór de fix, alle 8 slagen erna (bij de eerste run gemeten) |
| QUALITY-01 | `prepare` alleen onder de workerlock; labels per daemon/eigenaar; echte isolatie bewijzen | `prepare` weigert buiten de lock; `exclusive` reentrant; `attest`/`gate` nemen de lock zelf; label `eh-quality=<hash(stateDir)>` per eigenaar; uitvoerbaar TestLab-pakket (probes, beoordelaars, harnas, handleiding) | `herstel4` (3 nieuwe, faalden vóór de wijziging), `testlab-package.test.cjs` (negatieve beoordelaarstests). **Echte isolatie niet aangetoond: geen containerdaemon.** |
| PITMASTER-05 | Kaartnormalisatie voor kern én omgeving; onbekende eenheid weigeren; zelfde fixtures; OPEN-test geen bewijs | Branch `claude/kaart-temperatuureenheid` (v5.18.1) nagelopen en aangescherpt: volledige precisie (app = agent), historie, extra tests (°F-stall, °F-reverse sear op de Plus, omgeving, gemengde eenheden, geen onterechte gaarheid) | `bbq_planner_card` `tests/pitmaster-app-integratie.mjs` 14/14; mutatiecontrole: omrekening terugdraaien laat 7 van 14 falen |
| (algemeen) | Exact HEAD-testbewijs voor alle suites; verschil 8 versus 9 tests | [Bewijs herstelronde 4](../evidence/2026-12-14-herstel4.md) | 773/773 Amsterdam, 771 + 2 overgeslagen UTC |

Restrisico's: zie het bewijsbestand. ENERGY-06: bestaande historische `actualEur`-claims worden niet gemigreerd (reviewer: label als legacy vóór productie) — **niet opgelost in deze ronde**.


## Nachtreview 3 en vijfde ronde (14-12)

Uitslag van de reviewer (genoemd in de opdracht): **25 van 27 statisch VERIFIED**; CORE-03 gedeeltelijk open; QUALITY-01 BLOCKER; PITMASTER-05 statisch geverifieerd; twee nieuwe Pitmaster-bevindingen; architectuur GO MET OPMERKINGEN. De oorspronkelijke 27 blijven hierboven; **nieuwe bevindingen staan apart**.

| ID | Status na ronde 5 | Herstel | Bewijs |
| --- | --- | --- | --- |
| CORE-03 (restant) | REVIEW_READY (vijfde ronde) | Product-records: `failures` 0..1000 geheel, tijdstempels, `error`, privacyclassificatie (onbekend = privé), `limitedUntil`, `lastReportAt`; alleen het kapotte veld wordt hersteld, origineel bewaard; `forecastMonthKey` en historiesleutels accepteren alleen echte maanden/dagen | `tests/herstel5.test.cjs` |
| ENERGY-06 (restant) | REVIEW_READY | oude `actualEur` wordt `legacy_unconfirmed` (`legacyActualEur`, `confirmed:false`), oorspronkelijke waarde blijft in het geheugen; geen "definitief" zonder bronbewijs | idem |
| QUALITY-01 | OPEN — BLOCKER (isolatie niet aangetoond) | TestLab-pakket uitgebreid: preflight met daemon-identiteit (P1–P11), parallelle-procesproef, onbeheerde-hostuitvoeringproef, GO/NO-GO-uitslag, herhaalbaar | `tests/testlab-package.test.cjs`; **niet uitgevoerd op echte infrastructuur** |
| PITMASTER-06 (nieuw, HOOG) | REVIEW_READY | `bbq_planner_card` `claude/pitmaster-herstel-5` | zie BBQ-bewijs |
| PITMASTER-07 (nieuw, MIDDEL) | REVIEW_READY | idem | idem |
| PLATFORM-01..08 (nieuw) | ontwerp + RC1 | `docs/platform/`, `platform/` (branch `claude/platform-rc1`) | zie `docs/platform/ARCHITECTUUR.md` §10 |

## Review ronde 5 (14-12, 17:51) en zesde ronde

De reviewer: 26/27 oorspronkelijke statisch voorlopig VERIFIED, QUALITY-01 open. **Nieuwe bevindingen apart van de 27.**

| ID | Status na ronde 6 | Herstel | Bewijs |
| --- | --- | --- | --- |
| PRODUCT-05 (MIDDEL) | REVIEW_READY | beschadigde `nextAttempt` bij fout/mislukkingen → gecontroleerde nieuwe poging met backoff; privacy bij ontbrekende/ongeldige classificatie getest | `tests/herstel6.test.cjs` |
| ENERGY-11 (MIDDEL) | REVIEW_READY | ook lopende/toekomstige `actualEur` → `legacy_unconfirmed`, nergens rauw in uitvoer; test op directe lezers | idem |
| PLATFORM-14 (HOOG) | REVIEW_READY (code) — praktijk blijft BLOCKER | preflight: pin en dedicated-verklaring verplicht, andere containers blokkeren, strikte daemon-identiteit | `tests/testlab-package.test.cjs` |
| PLATFORM-09/10/11/12/13 | REVIEW_READY (RC2, fixtures) | branch `claude/platform-rc2`: commitgebonden vrijgave vóór fork, claim/restart/overdracht, proceslock, externe getuige, herstelmarkering, HA-leesproxy, veilige back-up | `platform/tests/platform.test.cjs` |
| PITMASTER-06 (HOOG) | REVIEW_READY | `bbq_planner_card` `claude/pitmaster-herstel-6` | BBQ-bewijs |
| QUALITY-01 | OPEN — BLOCKER | echte isolatie niet uitgevoerd | — |

## Review ronde 6 (14-12, 19:06) en zevende ronde

Nieuwe bevindingen apart van de 27. PLATFORM-09/10/11/12/13 en PITMASTER-06 bleven open (CHANGES_REQUESTED); PLATFORM-15 en -16 nieuw.

| ID | Status na ronde 7 | Herstel | Bewijs |
| --- | --- | --- | --- |
| PLATFORM-16 (HOOG) | REVIEW_READY | onbevoegde aanvraag heeft nooit effect; geldige eigen fence nodig; TOCTOU-hercontrole; byte-lengte-CSRF | `platform.test.cjs` |
| PLATFORM-15 (HOOG) | REVIEW_READY | artifactgebonden vrijgave; afdwinging per hartslag/timer en bij elke write | idem |
| PLATFORM-10/11 | REVIEW_READY | per-agent getuige + lease, bewezen overdracht, herstel via staging | idem |
| PLATFORM-12 | REVIEW_READY | per-agent token/allowlist, gefilterde bulk, WS-transport, streaminglimiet | idem |
| PLATFORM-13 | REVIEW_READY | quiesce-protocol, limieten, unieke paden, atomisch | idem |
| PLATFORM-14 | REVIEW_READY (code) — praktijk blijft BLOCKER | ps/info/context fail-closed, stabiele ID-pin | `testlab-package.test.cjs` |
| PITMASTER-06 | REVIEW_READY | `claude/pitmaster-herstel-7` | BBQ-bewijs |
| QUALITY-01 | OPEN — BLOCKER | echte isolatie niet uitgevoerd | — |
