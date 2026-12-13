# Agentarchitectuur

Eén proces per agent, zonder centrale service. Een agent werkt zonder HomeHub en zonder geopend dashboard.

```
Home Assistant ──GET──► agent/ (lib.cjs: EnergyAgent)
                          ├─ core/    herbruikbaar, geen energielogica
                          ├─ energy/  energielogica, deterministisch
                          ├─ geheugen: state.json · state.history.json · state.audit.jsonl
                          └─ status-server.cjs + ui.cjs ──► Ingress / 127.0.0.1
```

## Shared Agent Core (`agent/core/`)

| Onderdeel | Bestand | Gedrag |
| --- | --- | --- |
| Runtime | `../lib.cjs` (`EnergyAgent`) | Eén analyse tegelijk; fout in een verrijking stopt de basisanalyse niet. Nog niet los van Energy; pas generiek maken bij de tweede agent. |
| Scheduler/triggers | `scheduler.cjs` | Interval, sensorwijziging elke minuut, geen overlap, oplopende wachttijd na fouten. |
| Geheugen | `store.cjs`, `lock.cjs` | Atomisch, schema- en typecontrole, bewaart beschadigde bestanden; wijzigingen in een transactie onder een bestandslock. |
| Tool registry en policy | `policy.cjs` | Effecten per tool; `code_execution` alleen voor Quality en met controle op de uitvoeringsgrens; `external_write`, `physical`, `paid`, `data_export` zijn voor alle agents geblokkeerd in code. |
| Approval engine | `approvals.cjs` | open/later/goedgekeurd/afgewezen/verlopen. Registreert alleen. |
| Auditlog | `audit.cjs` | JSONL met hashketen en rotatie. |
| AI-provider en kosten | `ai-provider.cjs` | Alleen `none` en `mock`; budget € 0; time-out en uitval geven geen tekst. |
| Health | `health.cjs` | healthy/degraded/failing/paused/offline uit heartbeat en fouten. |
| Evaluatie | `../energy/evaluation.cjs`, `forecast.cjs` | Domeinspecifiek: advies en prognose achteraf toetsen. |

Grens van de policy: dit beschermt tegen fouten en ongewenste paden in deze code, niet tegen iemand die de code zelf wijzigt. Het Home Assistant-token bepaalt wat technisch mogelijk is; gebruik een account met minimale rechten.

## Energy (`agent/energy/`)

`history` (uurhistorie, 90 dagen) · `backfill` (eenmalig recorder) · `prices` (zelfde velden als de kaart, pariteit getest) · `charging` (30/40 kWh tot vertrektijd) · `patterns` (mediaan/MAD per uur, zon, praktijk) · `forecast` (maanddoel) · `evaluation` · `time` (Europe/Amsterdam, DST).

Regels: onbekend of verouderd is nooit nul; zonder ingesteld laadvermogen geen plan; zonder terugleverwaarde geen zon in de planning; schattingen en simulaties zijn gelabeld; "aangetoonde besparing" blijft leeg.

## Product (`agent/product/`)
`github` (alleen GET) · `report` (deterministisch, onvertrouwde tekst onschadelijk) · `agent` (niveau 4: eigen bestanden schrijven) · `run`. Gebruikt opslag, policy, audit en scheduler uit `core/`.

## Quality (`agent/quality/`)
`process` (zonder shell, geschoonde omgeving, tijdslimiet) · `verdict` (GO/NO_GO/INCOMPLETE) · `agent` (niveau 4: exacte commit in wegwerpmap, lokaal bewijs) · `isolation` (container met proeven; zonder bewijs geen uitvoering) · `run`. Geen schrijfpad naar GitHub. Onbeheerd draaien staat uit tot de isolatie op een echte runtime is bewezen.

## Hergebruik door een volgende agent

`core/` kopiëren of importeren, een eigen `AGENTS`-niveau staat al in `policy.cjs`. Een apart pakket komt pas als twee agents dezelfde code in twee repositories gebruiken.

## Verpakking

`node scripts/build-agent-app.cjs` kopieert `agent/**/*.cjs` naar `energy_agent_app/runtime/`; `--check` bewaakt pariteit.
