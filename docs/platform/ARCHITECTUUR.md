# Agent Platform 2027 — technisch architectuurdocument

**Status: ontwerp ter onafhankelijke review (issue #116). Niets geïnstalleerd, gemigreerd of geactiveerd.** Dit is onderzoek en voorbereiding; geen VM, geen serverwijziging, geen HomeHub-wijziging, geen betaalde dienst, geen GitHub Actions. De herstelwerkzaamheden aan de eerste vier agents behouden prioriteit; de bouw begint pas na goedkeuring van de architectuur, controle van de hardware en de reviewgates.

## 1. Inventarisatie (actuele code, 14-12-2026)

| Onderdeel | Waar | Centraal herbruikbaar? | HA-specifiek? | Aanpassing voor centrale hosting |
|---|---|---|---|---|
| Shared Agent Core (`agent/core/`: scheduler, store, lock, audit, policy, approvals, health, ai-provider) | Energiehuis | **Ja**, domeinloos (CommonJS, Node 22) | Nee | Verhuizen naar een eigen pakket zodra twee repositories het gebruiken (reeds besloten in ARCHITECTURE.md). Lock werkt alleen binnen één host/PID-namespace → centrale runtime moet één proces per agent en één eigenaar per opslagmap afdwingen. |
| Energy Agent (`agent/lib.cjs`, `energy/*`) | Energiehuis | Logica ja | **Ja**: `HomeAssistantReader` (REST `/api/states`, `/api/history`), Ingress-pagina met peer `172.30.32.2`, app-opties (`start.cjs`) | Reader achter een Connector-interface; status-UI vervalt voor het Control Center; `start.cjs` blijft voor de HA-app. |
| Product Agent (`agent/product/*`) | Energiehuis | **Ja** | Nee (alleen GitHub GET) | Geen; kan als eerste draaien. |
| Quality Agent (`agent/quality/*`) | Energiehuis | Regie ja; uitvoering nee | Nee | Uitvoering → Worker op TestLab (zie §5); `ContainerAdapter` blijft de enige uitvoeringsweg. |
| Pitmaster Agent (`agent/pitmaster/*`, ESM) | BBQ Planner | Logica ja (gebruikt `engine/eta.mjs`) | **Ja**: WebSocket `get_states` en `frontend/get_user_data` per HA-gebruiker | **Duplicaat**: eigen `writeJson`/`load`, eigen opslag, geen `core/`. Naar de gedeelde kern brengen; ESM↔CJS-brug via dynamische import. |
| Innovation (`ai-ideeenradar`), Family, Engineering, Construction, Orchestrator | apart / ontwerp | Nog niet | Nee | Niet gecontroleerd in deze sessie (andere repositories). |

**Reeds aanwezig en dus niet opnieuw te bouwen:** scheduler (interval, sensor-trigger, backoff), atomische opslag met domeinvalidatie en herstel (CORE-03), lock, hash-gekoppeld auditlog, policy/toolregistry met geblokkeerde effecten, goedkeuringsengine (registreert alleen), health, AI-provider (`none`/`mock`, budget € 0), container-adapter met isolatieproeven, statusserver + UI. Het platform **bundelt en hosts** deze onderdelen; het schrijft ze niet over.

**Dubbele runtimes en opslag (nu):** (a) elke agent heeft een eigen `run.cjs` met eigen schedulerbedrading; (b) Pitmaster heeft een eigen opslaglaag; (c) Energy draait straks zowel als HA-app als op het platform; (d) JSON-bestanden per agent zonder gemeenschappelijke back-up.

**Moet de Energy Agent-app blijven?** Ja, als **dunne HA-verpakking**: dezelfde runtime-code, andere Connector. Zolang het platform niet is vrijgegeven is de app de enige route. Daarna draait Energy in precies één van beide omgevingen (zie §6, "single-writer"), nooit beide. De app blijft als terugval.

## 2. Ontwerp: vier modulaire onderdelen

Diagram: [DIAGRAM.md](DIAGRAM.md).

### 2.1 Agent Runtime (`platform/runtime`)
Eén proces per agent (isolatie bij fouten), gestart en bewaakt door een supervisor (systemd of Compose `restart: unless-stopped`).
- **Scheduler:** `core/scheduler.cjs` per agent; schema's uit de configuratie, bedienbaar via het Control Center (frequentie, pauzeren).
- **Geheugen:** `core/store.cjs` met domeinvalidatie. Aanbevolen: **SQLite (WAL) voor platformgegevens** (agentregister, goedkeuringen, auditindex, AI-gebruik, configuratieversies) en de bestaande JSON-geheugenbestanden voor agentdomeinen tot ze één voor één worden gemigreerd. Eén eigenaar per agentmap.
- **Configuratie:** één JSON-document per agent, schema-gevalideerd, versiebeheerd (vorige versies bewaard), secrets nooit in het document maar als verwijzing naar een secretstore (§7).
- **Health:** `core/health.cjs`, heartbeat per agent; supervisor herstart na falen met oplopende wachttijd en crashlus-stop (geen oneindige herstart).
- **Auditlog:** `core/audit.cjs` (hashketen), plus export. **Bevoegdheden:** `core/policy.cjs`; niveau en effecten per agent afgedwongen, niet configureerbaar vanuit de agent zelf. **Goedkeuring:** `core/approvals.cjs`; een goedkeuring registreert alleen.

### 2.2 Agent Control Center (`platform/control`)
Nederlandstalige PWA (mobile-first: iPhone, tablet, desktop), achter Tailscale. Server-gerenderde lichte frontend zonder zwaar framework; hergebruikt `agent/ui.cjs` en de bestaande browsertests (320–1280 px) als vertrekpunt.
Schermen: agentoverzicht met live status · detail per agent (laatste/volgende analyse, bevindingen, advies, ontbrekende gegevens) · start/stop/pauze · frequentie · adviezen en goedkeuringen · activiteit en historie · logs/fouten (opgeschoond) · versies en terugzetten · back-ups en herstel · AI-gebruik en kosten · gezondheid van het platform zelf.
Regels: elke schrijfactie (start/stop/instelling/goedkeuring) is een audit-gebeurtenis met gebruiker; goedkeuren vraagt de getoonde versie (bestaand mechanisme); geen apparaatsturing of productieautomatisering, alleen agentbeheer.

### 2.3 Agent Connectors (`platform/connectors`)
Eén contract, meerdere implementaties; elke connector declareert zijn **effect** (`read`, enz.) en host-allowlist; policy blokkeert de rest.
| Connector | Richting | Notities |
|---|---|---|
| Home Assistant | lezen (REST/WebSocket) | token per agent met minimale rechten; HTTP alleen naar adres binnen het eigen netwerk (bestaande regel); voor Pitmaster het gebruikersdocument `bbq_planner_session_v1` (token van dezelfde HA-gebruiker). |
| GitHub | lezen (GET) | publieke repos zonder token; privé alleen fine-grained read-only token als secret-verwijzing. |
| Energiehuis / BBQ Planner / Family Planner | lezen (en later voorstellen terugleggen) | via hun eigen statuscontract; schrijven alleen na akkoord en eigen goedkeuringspad van die app. |
| Toekomstige apps | idem | connector-checklist (§ INTEGRATIECONTRACTEN). |

### 2.4 Agent Workers (`platform/workers`)
Zware en onvertrouwde taken draaien **buiten** de runtime: wegwerpcontainers op de TestLab-VM, via de bestaande `ContainerAdapter` (geen netwerk, alleen-lezen root, cap-drop ALL, no-new-privileges, niet-root, CPU/geheugen/pids/schijf, time-out, opruiming per eigenaar). **Fail-closed:** zonder aangetoonde isolatie (`attest`) draait niets. De worker heeft geen toegang tot productiecredentials, het productienetwerk of de secretstore. QUALITY-01 blijft de gate: geen Worker-activering vóór het praktijkbewijs.

## 3. Centrale AI Gateway (`platform/ai-gateway`) — voorbereiding, niets geactiveerd
Uitbreiding van `core/ai-provider.cjs` (nu `none`/`mock`, budget € 0).
- **Niveaus per taak:** (0) deterministisch, geen AI (standaard, € 0); (1) lokaal model (bijv. via een lokale inferentieserver op de TestLab/Linux-VM of de host, alleen als hardware het toelaat); (2) optionele externe provider, **standaard uit**.
- **Modelkeuze per taak** in een beleidsbestand: taak → toegestane niveaus → model → max. tokens → time-out; een taak zonder toegestaan niveau valt terug op deterministisch.
- **Budget en registratie:** limiet per agent/taak/maand in euro's, harde stop bij overschrijding (fail-closed), gebruiksregistratie (tijd, agent, taak, model, tokens, kosten) in de platformdatabase en het Control Center. Registratie bevat **geen prompts of persoonsgegevens**.
- **Gegevensbescherming:** classificatie per invoer (`publiek`, `intern`, `persoonlijk`); `persoonlijk` (Family, kinderen, meetgegevens van de woning) gaat **nooit** naar een externe provider; redactie voor het versturen; bronteksten zijn onvertrouwde gegevens en nooit instructie; een externe provider vraagt per taak expliciet eigenaarsakkoord, een apart secret en een egress-allowlist.
- Geen betaalde API's geactiveerd; geen sleutels aangemaakt.

## 4. Hosting (samenvatting; volledige vergelijking: [HOSTINGVERGELIJKING.md](HOSTINGVERGELIJKING.md))
**Aanbeveling: Ubuntu Server LTS in VMware, met Docker Compose in de VM** (voorkeursarchitectuur van de eigenaar, bevestigd door de vergelijking). Home Assistant houdt zijn eigen VM; TestLab is een aparte VM (zonder route naar productie); Tailscale voor externe toegang (alleen in de Platform-VM, geen poorten naar internet).

## 5. Beveiligingsmodel — zie [BEVEILIGING.md](BEVEILIGING.md)
## 6. Migratie, roadmap, acceptatie, installatie/terugval — zie [MIGRATIE_EN_ROADMAP.md](MIGRATIE_EN_ROADMAP.md)
## 7. Integratiecontracten en repositorystructuur — zie [INTEGRATIECONTRACTEN.md](INTEGRATIECONTRACTEN.md)
## 8. Openstaande besluiten — zie [BESLUITEN.md](BESLUITEN.md)

## 9. HomeHub
Het platform is een **zelfstandige applicatie** met een gedocumenteerde API (INTEGRATIECONTRACTEN §API). Runtime en Control Center werken zonder HomeHub; HomeHub kan later als toegangspunt dezelfde API consumeren (alleen lezen + goedkeuringen doorsturen), met apart akkoord. HomeHub blijft on hold en ongewijzigd.

## 10. Reviewbevindingen op dit ontwerp (PLATFORM-01..08, apart van de oorspronkelijke 27)
| ID | Onderwerp | Uitwerking | RC1-bewijs |
| --- | --- | --- | --- |
| PLATFORM-01 | Single-writer | [FENCING.md](FENCING.md) | `runtime/ownership.cjs`, supervisor-tests |
| PLATFORM-02 | Technisch afgedwongen rechten, HA alleen lezen | [RECHTEN.md](RECHTEN.md) | `deploy/compose.yml` (voorbeeld); leesproxy nog te bouwen |
| PLATFORM-03 | Workerprotocol | [WORKERPROTOCOL.md](WORKERPROTOCOL.md) | alleen ontwerp |
| PLATFORM-04 | Authenticatie Control Center | [AUTHENTICATIE.md](AUTHENTICATIE.md) | API: CSRF/rollen/herbevestiging getest; passkeys nog te bouwen |
| PLATFORM-05 | Gedeelde kern | [GEDEELDE_KERN.md](GEDEELDE_KERN.md) | manifest pint exacte `coreVersion` |
| PLATFORM-06 | Back-ups | [BACKUPS.md](BACKUPS.md) | `runtime/backup.cjs` + tests |
| PLATFORM-07 | Hardware-inventarisatie | `scripts/platform/Inventarisatie-ASUS.ps1` | syntaxis gecontroleerd met PowerShell 7.4 en doorlopen met nagebootste CIM-uitvoer; niet op echte Windows |
| PLATFORM-08 | AI Gateway | [AI_GATEWAY.md](AI_GATEWAY.md) | alleen ontwerp |
RC1-code en Control Center: [../../platform/README.md](../../platform/README.md); schermafdrukken in `screenshots/` (testdata).

### Aanvullende reviewbevindingen (ronde 5–6; apart van de 27)
| ID | Onderwerp | Uitwerking RC3 |
| --- | --- | --- |
| PLATFORM-09 | Vrijgave vóór start | commit- én artifactgebonden `GateStore`, fixture-only RC |
| PLATFORM-10 | Eigenaarschap | per-agent getuige, lease (`runId`), bewezen overdracht, proceslock |
| PLATFORM-11 | Herstelquarantaine | marker vóór extractie, staging + promotie, alleen geverifieerd te bevestigen |
| PLATFORM-12 | HA-leestoegang | per-agent token + allowlist, gefilterde bulk, WS-transport, streaminglimiet |
| PLATFORM-13 | Back-ups | quiesce-protocol, limieten overal, unieke paden, atomisch |
| PLATFORM-14 | TestLab-preflight | zie branch `claude/herstel-7` (fail-closed) |
| PLATFORM-15 | Intrekken tijdens uitvoering | afdwinging per hartslag/timer en bij elke write |
| PLATFORM-16 | Agent-API | geen effect van onbevoegde aanvragen; TOCTOU-hercontrole |
