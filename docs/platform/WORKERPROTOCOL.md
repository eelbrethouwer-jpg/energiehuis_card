# PLATFORM-03 — Workerprotocol (Platform ↔ TestLab)

Doel: de Quality Agent laat tests draaien op de TestLab-VM zonder dat de worker iets van productie kan bereiken of de gate kan omzeilen. Het kanaal is **pull-gebaseerd**: de worker haalt taken op; het platform bereikt de worker nooit.

## Kanaal en authenticatie
- De worker maakt uitgaand verbinding met één eindpunt op de Platform-VM (`https://platform:9443/worker/v1`), via Tailscale of een apart host-only netwerk. **mTLS** met een worker-clientcertificaat (privé-CA van het platform, intrekbaar, korte geldigheid) — geen zelfbedachte cryptografie. De poort accepteert uitsluitend dit certificaat.
- De worker heeft **geen** route naar HA, GitHub-tokens, het Control Center of de secretstore; de firewall van de TestLab-VM laat alleen dit ene doel toe (en tijdens installatie het ophalen van het image).

## Taak (platform → worker, bij `GET /worker/v1/next`)
```
{ "taskId": "<uuid v4>", "nonce": "<128-bit>", "issuedAt", "expiresAt",
  "repo": "owner/naam", "commit": "<volledige 40-hex SHA>",
  "command": { "id": "tests", "kind": "node-test", "argv": [...], "allowedSkips": 2 },
  "limits": { "cpus":2, "memoryMb":2048, "pids":512, "diskMb":1024, "timeoutSec":900 },
  "sig": "<HMAC-SHA256 over alle velden, sleutel alleen op platform en worker>" }
```
- **Unieke taak-ID + nonce + `expiresAt`:** de worker onthoudt verwerkte `taskId`s (replaybescherming) en weigert verlopen of herhaalde taken.
- **Exacte commit:** alleen een volledige SHA, nooit een branch of tag. De **worker** haalt de broncode zelf op uit de publieke repository (read-only, zonder token); het platform stuurt **geen bestanden** (geen ongecontroleerde bestandsoverdracht). Een privérepository wordt niet ondersteund tot apart besluit.
- **Begrensde opdrachten:** `command` komt uit een vertrouwde allowlist in de platformconfiguratie (`id` → `argv`), niet uit de geteste repository; de worker valideert `argv` tegen zijn eigen kopie van de allowlist. Limieten zijn maxima die de worker niet mag verruimen.
- **Geen productiecredentials:** de taak bevat geen geheimen; de container draait zonder netwerk, zonder omgevingsgeheimen (bestaande `ContainerAdapter`).

## Uitvoering op de worker
Alleen via de bestaande `ContainerAdapter` met de workerlock en label per eigenaar; `attest()` moet geslaagd zijn voor de taak start (fail-closed). Een taak start nooit direct op de host.

## Resultaat (worker → platform, `POST /worker/v1/result`)
```
{ "taskId", "nonce", "commit", "startedAt", "finishedAt", "status": "completed|timeout|cancelled|error",
  "tests": {"total":int,"passed":int,"failed":int,"skipped":int}, "reporterNonce": "...",
  "outputTail": "<max 64 KiB, opgeschoond>", "attestation": {"isolationProof":"<hash van laatste geslaagde proef>","image":"…@sha256:…"},
  "sig": "<HMAC>" }
```
Het platform valideert: bekende en nog openstaande `taskId`, gelijke `nonce` en `commit`, schema en groottes (alle getallen gehele niet-negatieve getallen, `passed+failed+skipped ≤ total`), geldige HMAC, tijdstempels binnen de taakgeldigheid, `status` uit de vaste lijst, en past de bestaande verdict-regels toe (`requiredTests`, `minTests`, `allowedSkips`). Een tweede resultaat voor dezelfde taak wordt genegeerd (idempotent). De worker is een **bron van meetgegevens, geen gezag**: het oordeel (GO/NO_GO/INCOMPLETE) wordt op het platform berekend.

## Time-outs, annuleren
Taak heeft een harde `timeoutSec`; de worker doodt de container (bestaand) en meldt `timeout`. Annuleren: `GET /worker/v1/next` en een lopende `GET /worker/v1/cancel?taskId=` (long-poll, door de worker elke 5 s gevraagd) leveren een annuleringsmarkering; de worker stopt en ruimt op. Geen antwoord van de worker binnen `timeout + 60 s` → taak `INCOMPLETE`, nooit geslaagd.

## Fail-closed
Geen worker-heartbeat, ongeldig certificaat, mislukte `attest`, verlopen taak, schemafout of HMAC-fout → geen uitvoering resp. resultaat afgewezen en gelogd. Zonder bewezen isolatie (QUALITY-01) wordt het worker-eindpunt niet ingeschakeld.

## Tests (RC1, fictief)
Replay van een taak · verlopen taak · gemanipuleerde argv · branchnaam i.p.v. SHA · resultaat met verkeerde nonce/commit/taskId · tweede resultaat · onmogelijke aantallen · te grote uitvoer · ongeldige HMAC · worker zonder certificaat · worker zonder bewezen isolatie.
