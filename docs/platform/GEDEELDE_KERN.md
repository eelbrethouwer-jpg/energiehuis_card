# PLATFORM-05 — Versiebeheerde gedeelde Agent Core

Probleem: `agent/core/` bestaat nu als bron in Energiehuis, als gekopieerde runtime in `energy_agent_app/runtime/` (door `build-agent-app.cjs`), en Pitmaster (BBQ Planner) heeft een eigen opslaglaag. Het platform zou een derde kopie maken.

## Besluit
1. **Eén bron:** de kern wordt een eigen pakket **`@eelco/agent-core`** in de nieuwe repository `agent-platform` (map `core/`, met de bestaande tests en git-geschiedenis via `git filter-repo`/subtree).
2. **Semver met exacte pins:** elke agent en elke verpakking (HA-app, platform-image, BBQ Pitmaster) pint een **exacte** versie (`"@eelco/agent-core": "1.4.2"`, geen bereik) en een integriteitshash (lockfile). Kernreleases krijgen een tag en een `CORE_VERSION`-bestand; de kern exporteert `coreVersion` en schrijft die in elk statuscontract en auditlog (`core: 1.4.2`).
3. **Distributie zonder netwerk-npm:** het pakket wordt als tarball (`npm pack`) bij een GitHub-release gepubliceerd en met `sha256` vastgezet (geen publiek register nodig). `build-agent-app.cjs` wordt `vendor-core.cjs`: het kopieert **exact die tarball** in `energy_agent_app/runtime/core/` en schrijft `core.lock.json` (`version`, `sha256`); `--check` faalt als de inhoud niet gelijk is aan de gepinde tarball (vervangt de huidige pariteitscontrole).
4. **Compatibiliteit:** kern-API volgt semver; breaking changes = major. Elke kernrelease draait de testsuites van **alle** consumenten (Energy, Product, Quality, Pitmaster) tegen de nieuwe versie vóór publicatie (contracttests); opslagschema's blijven achterwaarts leesbaar (CORE-03-regel: onbekend toekomstig schema nooit aanraken).
5. **Pitmaster (ESM) → kern:** de kern wordt tweevoudig geëxporteerd (`exports` met `require` en `import`); Pitmaster vervangt zijn eigen `writeJson`/`load` door `store.cjs`. Dit gebeurt in een eigen PR met behoud van de bestaande Pitmaster-tests.
6. **Overgang:** tot de nieuwe repository is goedgekeurd blijft `agent/core/` in Energiehuis de bron; wijzigingen gaan alleen daar, en de gepinde kopie in `agent-platform` wordt bij elke kernrelease bijgewerkt. Geen blijvende handmatige kopieën: een CI-vrije lokale controle (`vendor-core.cjs --check`) toont verschil.

## Acceptatie
Elke consumer toont zijn exacte kernversie in status en audit · `--check` faalt bij een handmatig gewijzigde kopie · contracttests slagen op alle consumenten · geen kernbestand komt in twee repositories als bewerkbare bron voor.
