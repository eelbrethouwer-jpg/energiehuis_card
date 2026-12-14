# Integratiecontracten en repositorystructuur

## Platform-API (v1, gedocumenteerd met OpenAPI bij bouw; alleen JSON, versioned `/api/v1`)
Authenticatie op elke aanroep; alle schrijfacties auditen. De runtime werkt zonder deze API of HomeHub; de API is een venster op de runtime.
| Methode + pad | Doel |
|---|---|
| `GET /agents` · `GET /agents/{id}` | status volgens het statuscontract (`agentId`, `version`, `commit`, `level`, `health`, `advice[]`, `permissions[]`, `missing[]`, `release`, `schedule`) |
| `POST /agents/{id}/pause` · `/resume` · `/start` · `/stop` | levenscyclus (audit; alleen eigenaar) |
| `PUT /agents/{id}/config` | nieuwe configuratieversie (schema-gevalideerd; vorige blijft) |
| `GET /agents/{id}/advice` · `POST /advice/{id}/review` | voorstellen; beoordeling met `version` (registreert alleen) |
| `GET /activity` · `GET /logs?agent=` | historie en opgeschoonde logs |
| `GET /ai/usage` · `GET /ai/policy` | gebruik en beleid (geen prompts) |
| `GET /backups` · `POST /backups` · `POST /backups/{id}/restore` | back-up en herstel (restore met bevestiging) |
| `GET /health` | platformgezondheid |
Foutcodes: standaard HTTP + `{code, message}`; onbekend schema/versie → 409, nooit stil overschrijven.

## Connector-contract (Node, in `platform/connectors`)
`id`, `effects[]` (uit `policy.cjs`), `allowedHosts[]`, `read(request) → {data, fetchedAt, quality}`; `quality` is `measured | stale | missing` — ontbrekend is nooit nul. Time-out, retries met backoff, rate-limit en foutclassificatie zitten in de connector, niet in de agent. Test: nagebootste bron + negatieve tests voor geblokkeerde effecten.

## Agent-contract
`manifest.json` (`id`, `version`, `level`, `effects`, `connectors`, `schedule`, `config-schema`), `run(context)` met `context.store`, `context.audit`, `context.tools`, `context.ai`. Een agent mag niets importeren buiten `core/` en zijn eigen map. Eén proces per agent.

## Voorgestelde repositorystructuur
Nieuwe repository **`agent-platform`** (publiek of privé naar keuze eigenaar), zodat geen applicatierepository zijn eigen runtime hoeft te dragen:
```
agent-platform/
  core/            # huidige agent/core (verhuisd, met behoud van tests en geschiedenis)
  runtime/         # supervisor, scheduler-bedrading, configuratie, back-up
  control/         # Control Center (server + PWA)
  connectors/      # ha, github, energiehuis, bbq, family
  ai-gateway/
  workers/         # worker-protocol + ContainerAdapter-koppeling
  agents/          # product, energy, pitmaster, quality, innovation … (elk met manifest)
  deploy/          # compose.yml, systemd-units, install-scripts, back-upscripts
  docs/            # architectuur, API (OpenAPI), runbooks
  tests/
```
Tot de eerste agent op het platform draait blijven `agent/` (Energiehuis) en `agent/pitmaster/` (BBQ Planner) de bron; verhuizen gebeurt per agent met behoud van testbewijs. Energy-HA-app blijft in Energiehuis als dunne verpakking.
