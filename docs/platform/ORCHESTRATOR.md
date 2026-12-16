# Werkstroom C — AI Orchestrator (ontwerp + minimale PoC) — 16-12-2026

Branch `claude/agent-runtime-orchestrator`, gebouwd op `claude/platform-rc3` (bb3e19a; nog niet onafhankelijk beoordeeld). Geen tweede orchestrator: dit is de dunne laag **bovenop** bestaande platformonderdelen (workerprotocol, fencing, centrale log, `node:sqlite`).

## 1. Actuele situatie (gecontroleerd)
Platform RC3 heeft supervisor, `GateStore`, fencing/ownership, `CentralLog` (met redactie), back-up, API/Control Center en een **workerprotocol voor TestLab** (pull, taskId+nonce+expiresAt, HMAC, allowlist, fail-closed). Een AI-opdrachtwachtrij, agentregistratie en resourceplanning ontbraken. Op de ASUS draaien (volgens de opdracht) Claude Code 2.1.347 en Codex CLI 0.177.4 onder `claude-worker`/`codex-worker` zonder sudo; GitHub-tokens, netwerkisolatie en centrale aansturing zijn **nog niet af** — niets daarvan is door mij gecontroleerd (geen toegang tot de server).

## 2. Workflow → componenten
| Stap | Wie | Component | Status in deze branch |
|---|---|---|---|
| 1 Idee (of uit AI Ideeënradar) | Eelco | Ideeënradar/portaal | ontwerp |
| 2 Ontwerp + acceptatiecriteria | ChatGPT | via GitHub (PR/issue); **geen** SSH vanuit een chat | ontwerp |
| 3 Opdracht klaarzetten | Orchestrator | `job.cjs` envelope (HMAC) → `queue.cjs` `submit` (status `proposed`) | **gebouwd + getest** |
| 3b Goedkeuring start | Eelco | `queue.approve` (alleen `owners`; later passkey, zie HomeHub-ontwerp) | **gebouwd** |
| 4 Implementatie | Claude Code | soort `implement` | ontwerp: bestaat in het schema, **nooit uitvoerbaar** in de PoC |
| 5 Onafhankelijke tests | Codex | soort `independent-test` | ontwerp (zelfde) |
| 6 Kwaliteitscontrole | Quality Agent | soort `quality-check`; `queue.verify` door een ander dan de uitvoerder | verify **gebouwd**; QUALITY-01 blijft BLOCKER |
| 7 Onafhankelijke review | ChatGPT | PR-commentaar | proces |
| 8 Overzicht + akkoord | Eelco | Control Center | ontwerp |
| 9 Release | Eelco | **buiten de orchestrator**: bestaand ondertekend-manifestproces; geen worker-soort kan releasen/mergen | bewust afwezig |

## 3. Opdrachtformaat, statussen, ID's
Envelope (strikt gevalideerd, onbekende velden geweigerd): `taskId` (uuid v4), `nonce`, `issuedAt`, `expiresAt` (≤ 24 u), `kind`, `agent`, `repo`, **`commit` (volledige SHA, geen branch/tag)**, `command{id}` (allowlist), `acceptance[]` (1–10), `limits{timeoutSec ≤ 900, maxOutputKb ≤ 256}`, `requestedBy`, `class:'A'`, `sig` (HMAC-SHA256 over alle velden). Klasse B (merge, release, productie, HA, Proxmox, rechten) bestaat niet als worker-soort.
Statussen: `proposed → approved → claimed → running → reported → verified`; zijpaden `rejected`, `cancelled`, `expired`, `failed`; `claimed/running → approved` alleen via `sweep()` voor idempotente alleen-lezen soorten (max. 2 pogingen). Elke overgang wordt gevalideerd en in een **hash-gekoppeld auditlogboek** vastgelegd (manipulatie wordt gedetecteerd).

## 4. Agentregistratie en resourceplanning
`Registry`: elke agent een **eigen serviceaccount**, geen `root`, geen gedeeld account. `canStart`: een taak start alleen als vrij geheugen (na 512 MB reserve) ≥ behoefte en de agent zijn limiet niet overschrijdt. Behoefte: Claude Code **4096 MB (officiële minimumeis)**; Codex 2048, Quality 1024, runner 64 (**schattingen, niet gemeten**). Gevolg voor de dev-VM (4 GB): **één** Claude-Code-taak tegelijk, en dan geen gelijktijdige zware test; Codex en Claude gelijktijdig vraagt ≥ 8 GB in die VM (niet beschikbaar op 12 GB totaal).

## 5. Worktrees, time-outs, stoppen
Worktrees (ontwerp, nog niet in code): `git worktree add ~/work/<repo>/wt/<taskId> -b <agent>/<taskId> <commit>` per taak en per agentaccount; nooit dezelfde branch voor twee agents; opruimen na `verified/failed`. Time-out: harde `timeoutSec` (kill), lease van 60 s met heartbeat; **noodstop**: bestand → `claim()` levert niets, lopende taken worden niet doorgezet; `cancel` door de eigenaar verhoogt de fence zodat een lopende worker niet meer kan rapporteren.

## 6. Bescherming en credentials
Ongeautoriseerde opdrachten: onbekende/ongeldige handtekening, hergebruikte nonce (replay), andere inhoud onder bekende taskId, verlopen, buiten allowlist, niet goedgekeurd door een `owner` → **geweigerd en getest**. Worker controleert zelf opnieuw (handtekening, geldigheid, eigen allowlist, repository binnen de werkmap, realpath-controle tegen symlinks). Uitvoering zonder shell, met minimale omgeving (geen tokens), `core.hooksPath=/dev/null`, uitvoer begrensd en opgeschoond. Credentials: per account een eigen fine-grained GitHub-token (alleen benodigde repo's, geen Actions/admin); **geen** HA-, Proxmox- of productiegegevens op de dev-VM.

## 7. Officieel ondersteunde aansturing met bestaande abonnementen (onderzocht 16-12-2026)
| Methode | Bron en status | Zonder API-kosten? | Beperking |
|---|---|---|---|
| Claude Code **Remote Control** (telefoon ↔ sessie op de VM) | officiële docs, eerder bevestigd | Ja (claude.ai-login) | Interactief/menselijk; API-sleutels en `setup-token` kunnen geen Remote Control opzetten |
| Claude Code **`claude -p`** (headless/niet-interactief), `--allowedTools`, `--output-format`, exitcodes | code.claude.com/docs/en/headless, opgehaald 16-12-2026 | Ja, met abonnementslogin; **`--bare` gebruikt het abonnement niet** (vereist API-sleutel) | Verbruik telt tegen abonnementslimieten; precieze regels voor geautomatiseerd gebruik **niet geverifieerd** — lees de gebruiksvoorwaarden |
| `claude setup-token` → `CLAUDE_CODE_OAUTH_TOKEN` voor scripts | docs: "voor CI en scripts, vereist een Claude-abonnement" | Ja | Token = geheim met brede rechten; 0600/credential, intrekbaar |
| Achtergrondsessies (`claude --bg`, `claude agents --json`, `attach`, `stop`, `respawn`) | cli-reference (versie-afhankelijk; **controleren met `claude --help` op 2.1.347**) | Ja | Niet te combineren met `-p` |
| Claude Code in GitHub Actions | officieel | **Nee** (API-sleutel) en Actions zijn uitgesloten | niet gebruiken |
| **Codex CLI** `codex exec` (niet-interactief) | alleen een verwijzing in de repo-docs bevestigt dat de modus bestaat; **developers.openai.com is onbereikbaar → niet geverifieerd** (opties, sandbox, plan-limieten) | Waarschijnlijk met ChatGPT-login, **niet bewezen** | Verifiëren op de VM met `codex exec --help` |
| **ChatGPT-chat** | Heeft **geen** SSH/server-toegang | — | Alleen via GitHub (PR/issue), bestanden of de gebruiker |
Conclusie: opdrachten van buiten kunnen zonder API-kosten via de abonnementslogin op de VM (headless of Remote Control), mits de limieten van Pro/Plus volstaan en de voorwaarden dit toestaan — **dat laatste is niet geverifieerd**.

## 8. PoC (uitgevoerd lokaal)
`node platform/orchestrator/poc.cjs`: ChatGPT-voorstel → niet claimbaar zonder goedkeuring → Eelco keurt goed → worker voert `git log` uit op een exacte commit van een tijdelijke fictieve repo → rapport → Quality verifieert → auditketen intact (6 regels). **Geen AI-aanroep, geen netwerk, geen server.**
Tests: `node --test platform/tests/orchestrator.test.cjs` = 13 geslaagd (ook met `platform.test.cjs`: 46/46). De test vond een echte fout (overgang `running → approved` ontbrak voor het opnieuw aanbieden na verlopen lease) en een tweede (afkappen van uitvoer in één brok werd niet als `truncated` gemeld); beide hersteld.
## 9. Risico's, acceptatie, vervolg, GO/NO-GO
Risico's: HMAC-sleutel gedeeld tussen platform en worker (sleutelbeheer open); `node:sqlite` is in Node 22 experimenteel (status in 24 niet gecontroleerd); schattingen van geheugen; Claude/Codex-aansturing niet op de VM getest; geen netwerkkanaal (workerprotocol-transport nog te bouwen); QUALITY-01 BLOCKER.
Acceptatie voor de volgende stap: (1) onafhankelijke review van `job/queue/runner`; (2) op de VM: `claude -p "..." --allowedTools "Read,Grep,Glob"` in een worktree onder `claude-worker` als read-only soort; (3) idem `codex exec` na verificatie; (4) negatieve tests blijven groen. Vervolg: soort `implement` pas na (1)+(2)+QUALITY-01.
**GO MET OPMERKINGEN** voor review van de PoC-code. **NO-GO** voor uitvoerbare `implement`/`independent-test` en voor installatie op de server.
