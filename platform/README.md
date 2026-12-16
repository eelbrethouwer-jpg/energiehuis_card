# Agent Platform — RC3-kandidaat (fixture-only) (voorgestelde structuur voor de repository `agent-platform`)

**Status: technische basis, alleen FICTIEVE agents en testdata. Niets geïnstalleerd, geen productieconnectors, geen echte agents gemigreerd.** De map staat hier als voorbereiding; de repository `agent-platform` wordt pas aangemaakt na akkoord van de eigenaar. Hergebruikt `agent/core/` (scheduler, store, lock, audit, policy, health) via relatieve imports; er is geen kopie.

| Onderdeel | Bestand | Wat het doet | Test |
|---|---|---|---|
| Manifest | `runtime/manifest.cjs` | valideert agentmanifest (id, exacte kernversie, niveau, effecten, schema, entry); geblokkeerde effecten geweigerd | `platform.test.cjs` |
| Vrijgave | `runtime/gates.cjs` | commitgebonden vrijgave in de vertrouwde database; geen start zonder | idem |
| Eigenaarschap/fencing | `runtime/ownership.cjs` | claim/restart/overdracht gescheiden, exclusieve proceslock, quarantaine (kloon, klok, herstelmarkering, externe getuige), fencing bij alle agentschrijfacties | idem |
| HA-leesproxy | `connectors/ha-read-proxy.cjs` | enige houder van het HA-token; alleen GET-leesroutes | idem |
| Supervisor | `runtime/supervisor.cjs` | start/stopt/pauzeert/hervat, herstart met backoff, crashlusstop, fail-closed zonder eigenaarschap, zeven statussen | idem |
| Configuratie | `runtime/config.cjs` | schema-validatie, geheimen geweigerd, versiegeschiedenis | idem |
| Centrale logging | `runtime/logs.cjs` | JSONL, rotatie, redactie, crashbestendig | idem |
| Back-up | `runtime/backup.cjs` | consistente back-up zonder geheimen, `age`-versleuteling, verificatie in lege map | idem |
| API | `api/server.cjs` | `/api/v1`, fail-closed zonder auth, CSRF, rollen, herbevestiging, strikte CSP | idem |
| Control Center | `control/` | mobile-first Nederlandstalige PWA (overzicht, detail, goedkeuren, activiteit, fouten, planning, versies, back-ups, AI, systeem) | `control-center.browser.cjs` |
| Compose / installatie | `deploy/compose.yml`, `deploy/install.sh` | voorbeeld met minimale rechten; installatiehulp is standaard alleen een plan | `bash -n`, handmatig |
| Fixtures | `fixtures/` | fictieve agents (hartslag, crash) en manifesten | — |

## Draaien (lokaal, alleen testdata)
```
node --test platform/tests/platform.test.cjs
EH_BROWSER_CHANNEL=chromium node platform/tests/control-center.browser.cjs
node platform/demo.cjs 8480        # Control Center met voorbeeldgegevens op http://127.0.0.1:8480/
```
Vereist Node 22 (gebruikt het experimentele `node:sqlite`; een stabiele SQLite-binding is een open besluit).

## Wat RC1 nog **niet** is
Geen echte authenticatie (passkeys: PLATFORM-04; zonder `auth` geeft de API overal 401), geen Tailscale, geen mTLS-workerkanaal (PLATFORM-03), geen HA-leesproxy (PLATFORM-02), geen AI Gateway-code (PLATFORM-08), geen echte agents of connectors, geen gedeeld kernpakket (PLATFORM-05), geen geplande back-uptaak. Het Control Center toont elke bron met `source: fixture` als **TESTDATA**.


## RC3
Fixture-only: live-agents starten niet (`allowLive` uit; vereist een externe getuige en artifactgebonden vrijgave). Zie `docs/platform/FENCING.md` (aanscherping RC3) en `docs/platform/STAPPENPLAN_ELCO.md`.
