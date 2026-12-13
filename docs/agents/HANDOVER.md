# Overdracht

**Gecontroleerde basis:** `main` `71cc09e` (13-12-2026, na PR #111). **Actieve branch:** `feature/quality-agent-v01`; HEAD = laatste commit op die branch.

## Overname van Codex
- Alle lokale Codex-branches in de werkmap van 12-12 hebben dezelfde inhoud als hun remote; alleen ongevolgde screenshots. Niets aangepast in die mappen.
- Open PR's #24, #64, #86, #87, #94, #95, #99: niet aangeraakt.

## Uitgevoerd
Agentkern (`agent/core/`), energiemodules (`agent/energy/`), nieuwe Ingress-pagina, app 0.2.0, twee bugfixes (stil verlies van een analyse bij Windows-bestandsblokkade; overschreven CLI-beoordeling), Host-controle op loopback, documentatie.

## Gewijzigde bestanden
`agent/**`, `energy_agent_app/**`, `scripts/build-agent-app.cjs`, `.gitattributes`, `tests/energy-agent-core.test.cjs`, `tests/energy-agent-features.test.cjs`, `AGENTS.md`, `CLAUDE.md`, `PROJECT_STATUS.md`, `docs/agents/**`. De HACS-kaart en bundel zijn **niet** gewijzigd.

## Besluiten
Zie [DECISIONS.md](DECISIONS.md).

## Bekende beperkingen
- Niet op echte Home Assistant, iPhone of TestLab getest; geen Docker-build van de app.
- Zonverwachting is historie, geen weersvoorspelling. Geen koppeling met Cupra-laadpercentage: sessies zijn vaste 30/40 kWh.
- Uitkomst van een laadplan is een schatting op uurgemiddelden; een lopende sessie wordt niet herpland.
- Maandprognose vraagt 7 volledige dagen; tot dan een ruwe lineaire indicatie. Zonder gaskosten alleen een ondergrens. De rest van vandaag telt niet apart mee.
- `agent/README.md` beschrijft de Windows-runtime; die op de pc draait nog de oude code.
- De HACS Agent-tab toont de nieuwe onderdelen niet en werkt op iPhone niet (loopback); gebruik de Ingress-pagina.

## Kritieke beslissingen voor de eigenaar
Punt 1 en 2: **akkoord** (eigenaar, 13-12-2026). Punt 3 en 4 staan open.

1. Merge van 0.2.0 (en daarmee de app-update).
2. `AGENTS.md` §9 (zelfstandig niet-kritiek mergen en releasen) bevestigen.
3. Na installatie eventueel `approvals_ui` aanzetten.
4. Later: meldingen of laadsturing vragen HA-schrijfrechten.

## Product Agent 0.1
Gemerged met PR #111. `agent/product/` (GET-only, geen schrijfpad), `tests/product-agent.test.cjs`; zit niet in de Energy-app. Niet ingepland op een host: draait alleen als iemand hem start. Een token voor privérepositories is niet aangemaakt.

## Quality Agent 0.1
Branch `feature/quality-agent-v01`, bijgewerkt op `main` met de Product Agent: eigen PR. `agent/quality/`, `tests/quality-agent.test.cjs`. Niet ingepland. Browsersuites zitten niet in de standaardconfiguratie.

Let op: vanuit Git Bash op Windows bereikt alleen `TZ=UTC` Node. Eerdere lokale Amsterdam-runs draaiden in de tijdzone van de pc, met één overgeslagen zomertijdtest.

## Eerstvolgende opdracht
Na merge: installeer 0.2.0 op Home Assistant, stel `entities_json` (incl. `practice`, `gasCostMonth`), `charging_max_kw`, `monthly_target_eur` en eventueel `export_value_eur_kwh` in, en controleer 24 uur heartbeat, historie-import en het laadplan tegen de Zonneplan-prijzen. Daarna Pitmaster Agent volgens `ROADMAP.md`.

## Eerstvolgende opdracht
Installeer 0.2.0 op Home Assistant, stel `entities_json` (incl. `practice`, `gasCostMonth`), `charging_max_kw`, `monthly_target_eur` en eventueel `export_value_eur_kwh` in, en controleer 24 uur heartbeat, historie-import en het laadplan tegen de Zonneplan-prijzen. Daarna Quality Agent 0.1 op `agent/core`.
