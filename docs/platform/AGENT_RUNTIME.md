# Werkstroom B — Permanente agent-runtime (onderzoek en voorstel) — 16-12-2026

Niets is geïnstalleerd. Voorbereid: `platform/deploy/systemd/` (sjabloon-unit, back-uptimer, orchestrator-unit; **alleen leesbaar gecontroleerd, niet met `systemd-analyze` gevalideerd**).

## 1. Huidige situatie
Alle bestaande agents (`agent/`, `platform/`) zijn **Node.js (CommonJS), zonder externe afhankelijkheden**; eigen scheduler, opslag (atomair JSON en `node:sqlite`), audit, policy, health. Capaciteit (volgens de opdracht): 12 GB; HA 2 GB; dev-VM 4 GB; host ~1,5 GB (schatting) ⇒ **≈ 4,5 GB vrij** voor een productie-runtime.

## 2. Analyse en keuzes
| Vraag | Keuze | Reden |
|---|---|---|
| Python of Node.js | **Node.js** | Bestaande code en tests; één runtime; geen tweede ecosysteem; geen pakketten (supply chain). Python alleen waar een bibliotheek echt nodig is (nu niet). Let op: `node:sqlite` is experimenteel (Node 22); status in Node 24 **niet gecontroleerd** — alternatief JSON+atomair of `better-sqlite3` (extra afhankelijkheid) |
| systemd of containers | **systemd-services/timers voor productie-agents**; containers (rootless Podman) alleen voor TestLab-onbetrouwbare code | Geen daemon (~100–200 MB gespaard), per-eenheid sandboxing (`ProtectSystem`, `NoNewPrivileges`, `MemoryMax`, `CPUQuota`), `Restart=`, `StateDirectory`. Compose uit RC3 blijft voor TestLab |
| Serviceaccounts | `agent-<id>`, geen shell, geen sudo, `0700` statemap | Onderlinge scheiding; compromittering van één agent raakt de rest niet |
| Opslag | `StateDirectory=agents/<id>`; SQLite/JSON; **back-up** met `platform/runtime/backup.cjs` (age) + VM-back-up | Herstel getest in RC3 (lege map) |
| Taakwachtrij | `platform/orchestrator/queue.cjs` (sqlite) — geen tweede systeem | Zie ORCHESTRATOR.md |
| Herstart | `Restart=on-failure`, `StartLimitBurst`, bestaande supervisor-backoff en crashlusstop | Fail-closed |
| Health/heartbeat | agent schrijft heartbeat naar eigen status; Control Center/`status-server` leest; `WatchdogSec` (sd_notify) optioneel | Bestaand in Energy Agent (180 s) |
| Logging | journald + `CentralLog` (JSONL, rotatie, redactie) | Geen geheimen |
| Resources | `MemoryMax=256M` (Energy), 128M (overige), `CPUQuota`, `TasksMax` — **schattingen**, 14-daagse meting beslist | Past ruim binnen 4,5 GB |
| Config en secrets | `/etc/agents/<id>.json` (geen geheimen; validatie weigert geheimen) + `LoadCredential=` voor proxy-URL/tokens; nooit in omgeving/repo/log. `LoadCredential` sinds systemd v247; versie op Debian 13 **op de VM verifiëren** | |

## 3. Ontwikkeling ↔ productie
Dev-VM (`claude-worker`, `codex-worker`): wegwerp, geen HA/prod-credentials, vmbr-isolatie. **Productie-runtime**: afzonderlijke eenheid (voorstel: **onbevoegde LXC Debian 13, 1 GB RAM, 1 vCPU** of VM van 1 GB — kost ≈ 1 GB van de ≈ 4,5 GB vrij; aanmaken = Proxmox-wijziging, dus nu **niet** gedaan). Productie-agents zijn gewone Node-processen: **geen afhankelijkheid van een open Claude Code- of Codex-sessie**; AI is optioneel en via de AI Gateway (standaard `none`, € 0).

## 4. Deterministisch en lokaal eerst (tokens sparen)
Energy: prijsoptimalisatie, patronen, sluipverbruik, budget — allemaal deterministisch (zo gebouwd). Pitmaster: tijd/temperatuurberekening; Family: kalenderregels; Construction: stuklijst/rekenregels; Product/Quality: GitHub- en testdata; Orchestrator: statusmachine. **LLM alleen** voor vrije-tekstsamenvatting/ontwerp (Innovation, Engineering) en dan: cache op invoer-hash, vaste budgetten, via abonnementslogin in de dev-omgeving, door de mens goedgekeurd. Verwachting: > 90 % van de periodieke werklast vraagt geen LLM (schatting, niet gemeten).

## 5. Installatievoorstel (nog niet uitvoeren)
1. Akkoord Eelco + onafhankelijke review van RC3/orchestrator. 2. Aparte LXC/VM (Proxmox-wijziging, dry-run script in `home-server-infrastructure`). 3. Accounts + mappen, `node` 24 LTS-tarball met checksum. 4. Eerst alleen `agent@energy` in **simulatiemodus** (read-only via HA-leesproxy, zie Werkstroom A). 5. 7 dagen meten. 6. Back-up/herstelproef.
Acceptatie: herstart na stroomuitval zonder handmatige stap; unit stopt bij crashlus; geen proces als root; geheugen < `MemoryMax`; back-up herstelt in lege map; geen verzoek behalve GET via de proxy.
**GO MET OPMERKINGEN** (ontwerp); **NO-GO** voor installatie tot review en akkoord.
