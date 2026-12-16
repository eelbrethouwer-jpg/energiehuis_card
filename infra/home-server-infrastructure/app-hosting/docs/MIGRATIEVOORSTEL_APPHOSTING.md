# Herstel HomeHub en Family Planner op Proxmox (VM 103) — gebundeld installatie- en migratievoorstel

Status 16-12-2026 · statuslabels: **IMPLEMENTED/TESTED** (scripts + repetitie met gesimuleerde gegevens), **REVIEW_READY**, **BLOCKED** (fysieke/echte-productie-stappen), **PRODUCTION_GO** (niet gegeven; alleen Eelco).
Niets is geïnstalleerd of uitgevoerd op de server; alle scripts zijn dry-run tenzij `--uitvoeren`; er is geen productiegegeven aangeraakt, geen Actions gestart, niets gemerged of gereleased.

## 1. Gecontroleerde huidige situatie (uit de repositories)
| | Familie planner ("Family Hub") | HomeHub |
|---|---|---|
| Repo, versie | `eelbrethouwer-jpg/Familie-Planner` (privé), `0081fdb`, v0.5.5 | `eelbrethouwer-jpg/HomeHub` (privé), main `1273844`, v0.11.0 |
| Draait nu | **Al op Linux**: Ubuntu-VM onder VMware naast de HA-VM (docs/INSTALLATIE.md), systemd-unit `familie-planner`, gebruiker `planner` | **Windows 10** (ASUS): Core als geplande taak, Caddy als taak, `D:\HomeHub` (git-werkmap), `D:\HomeHubData` |
| Runtime | Node ≥ 22.18, **geen npm-pakketten**, draait `.ts` rechtstreeks, `node:sqlite` | Node 22+, geen runtime-afhankelijkheden, `node:sqlite` |
| Gegevens | Eén SQLite-bestand `family-hub.db` (WAL) + **`family-hub.db.secret`** (sleutel voor versleutelde Google/Microsoft/HA-tokens) + `/etc/familie-planner.env` + `backups/` (dagelijks, 14 stuks) | `homehub.db` (gebruikers, sessies, instellingen, auditlog), `core.env`, HA-tokenbestand, insights-spool, update-agentmappen |
| Gezinsgegevens | leden/rollen, agenda, taken/routines/sterren, boodschappen, voorraad, maaltijden, instellingen, apparaattokens | gebruikers en instellingen; **per-apparaat instellingen staan deels in `localStorage` van de oude origin** |
| Beheer-CLI | `--backup`, `--verify-backup`, `--restore [--yes]` (atomair, schemamigratie, WAL-opruiming, bewaart de oude DB) | `core/src/cli.ts`: `backup`, `create-user`, `list-users`; Windows-script `Backup-HomeHubCore.ps1` |
| Cookie | `fh_session`, `fh_device` | `hh_session` (geen botsing) |
| Updatevoorziening | `git pull` + herstart (docs) | **Updatecentrum met update-agent: Windows-specifiek** (`schtasks`, SID-rechten, junctions) |

**Belangrijke bevindingen**
1. **Familie planner migreert niet van Windows naar Debian maar van VMware-Ubuntu naar Proxmox-Debian**: dezelfde OS-familie, alleen de VM verhuist. Risico zit in de **sleutel** (`.secret`) en het env-bestand, niet in de code.
2. **HomeHub: de update-agent kan niet worden "behouden" op Linux.** Hij gebruikt `schtasks.exe`, Windows-ACL's en junctions; er is geen Linux-uitvoerder. Dat is **nieuwe functionaliteit** (buiten scope). Voorgesteld: op VM 103 bijwerken via dezelfde release-map + aanwijzer als `42-apps-deploy.sh` (met back-up vooraf en rollback), handmatig of door een toekomstige Linux-uitvoerder. De Updatecentrum-pagina in HomeHub blijft staan maar kan hier niets installeren — **expliciet beslispunt**.
3. De voorbeeld-unit in HomeHub (`infra/linux-vm/…/homehub-core.service.example`) noemt `core/server.ts`; dat bestand bestaat niet, de ingang is **`core/src/main.ts`** (gecorrigeerd in `config/homehub-core.service`).
4. **Origin-wijziging wist `localStorage`-instellingen** (HomeHub-eigen documentatie): vóór de overstap per apparaat **Exporteren** (Meer › Koppelingen en back-up) en na de overstap importeren.
5. **Debian 13 levert Node 20**; beide apps vragen ≥ 22.18. De scripts installeren het officiële Node 22/24-tarball met SHA-256-controle (niet via een download-naar-shell-pijp, niet via NodeSource). *Hetzelfde geldt niet voor VM 102 (Node 20.19.2): die draait de Energy Agent, niet deze apps.*
6. Beide repo's zijn **privé**: de VM krijgt **geen GitHub-token**; code komt als `git archive`-tarball met SHA-256 op een exacte commit (dat tarball heb ik lokaal gebouwd; zie §6).

## 2. Architectuur VM 103
```
iPhone/tablet/pc ──Tailscale (https)──► tailscale serve ──► Caddy (alleen 127.0.0.1) ──┬─ :8080 HomeHub (statisch + /api → Core 127.0.0.1:8781)
                                                                                      └─ :8090 Familie planner → app 127.0.0.1:3000
```
- **Caddy** alleen loopback (`config/Caddyfile`, gevalideerd met Caddy 2.8.4: "Valid configuration"; de Caddy-versie in Debian 13 is **niet geverifieerd**), headers uit de HomeHub-voorbeeldconfig, geen publieke poorten, `nftables` standaard dicht (SSH alleen via `tailscale0`).
- **Tailscale (beveiligde externe toegang)**: bestaand plan in `HomeHub/docs/ops/INFRASTRUCTUUR_V022.md` §7 hergebruikt: twee origins op één host delen cookies; de cookienamen verschillen (`hh_session` vs `fh_session`), dus werkbaar als noodoplossing, **beter** met Tailscale Services (eigen naam per app; beschikbaarheid in jullie plan **niet geverifieerd**) of twee nodes. Beslispunt.
- **Resources**: begin met **1 vCPU, 1024 MB** (uitbreidbaar tot 2048 MB; geen ballooning). Beide services `MemoryHigh=300M`/`MemoryMax=450M`. RAM-budget van de ASUS (12 GB): host ≈ 1,5 + HA 2 + dev 4 + agent-runtime 1 + app-hosting 1 = **≈ 9,5 GB** (schatting, niet gemeten) → ≈ 2 GB marge; 2 GB voor VM 103 laat ≈ 1 GB marge: alleen na meting.
- **Service-start, herstel, health**: `Restart=on-failure`, `StartLimit`, `onboot=1` (+ `startup order`) op Proxmox; `apphost-health.timer` elke 5 min (`/usr/local/sbin/apphost-health`: Familie planner, Core, Caddy, schijf).
- **Back-ups**: `apphost-backup.timer` dagelijks 02:40: Familie planner met `--backup` (+ `.secret` apart, 0600), HomeHub met `cli.ts backup`; controle op de nieuwste; **offsite-kopie is een handeling van Eelco** (zelfde schijf ≠ back-up) en Proxmox-`vzdump` van VM 103 naar aparte opslag (zie `13-backup-restore-validation.sh`).

## 3. Migratiefasen met GO/NO-GO (nooit overschrijven; onduidelijk = NO-GO)
| Fase | Handeling | GO-criterium |
|---|---|---|
| M0 | **Vóór alles**: per apparaat HomeHub-instellingen exporteren; verifieer een recente back-up van Familie planner (`--verify-backup`) en HomeHub; maak een VMware-snapshot van de oude VM | bestanden gezien en gecontroleerd |
| M1 | `40-vm103-create.sh` (dry-run → akkoord → uitvoeren) op een **bestaande template**; VM start nog niet met apps | VM-ID vrij, RAM 1–2 GB |
| M2 | `41-vm103-bootstrap.sh` (Node-tarball + SHA-256, caddy, accounts, mappen, units) | `caddy validate` OK, niets gestart |
| M3 | `42-apps-deploy.sh` ×2 (exacte commits + SHA-256) | SHA klopt; `current` verwijst naar release; **service nog niet gestart** |
| M4 | **Familie planner**: `43-familyplanner-export.sh` op de oude VM (leest alleen; schrijft alleen in nieuwe exportmap en eigen back-upmap) → bundel (0700) versleuteld naar VM 103 → `44-familyplanner-import.sh` | SHA256SUMS OK, `--verify-backup` OK, doel bestond niet, **sleutel aanwezig** |
| M5 | **HomeHub**: `46-homehub-export.ps1 -WhatIf` dan echt op Windows (gebruikt het bestaande back-upscript) → `45-homehub-import.sh` | integriteit + schema OK, doel bestond niet |
| M6 | Start diensten (`systemctl start`), healthcheck, inloggen, **aantallen vergelijken met `verify.txt`** (leden, boodschappen, taken); HomeHub-instellingen per apparaat importeren | alle controles groen |
| M7 | Tailscale + `tailscale serve`, ACL, HTTPS-origin; `PUBLIC_URL`/`COOKIE_SECURE`; PWA opnieuw op beginscherm | iPhone werkt via https |
| M8 | **Parallel draaien** (oud blijft ongewijzigd, **alleen-lezen gebruiken of uitzetten**: nooit twee schrijvende kopieën) ≥ 7 dagen, daarna pas oude VM uit; oude VM/snapshot minimaal 30 dagen bewaren | Eelco beslist |
Rollback: Proxmox: VM 103 stoppen; oude VM/Windows blijven ongewijzigd en worden weer gebruikt (eventuele nieuwe gegevens sinds de overstap gaan **niet** automatisch terug — dus M8 niet te kort). Binnen VM 103: aanwijzer `current` terugzetten + herstart; databaseherstel met de app-eigen `--restore` (bewaart de huidige DB).

## 4. Testbewijs (gesimuleerde gegevens, lokaal, Node 22.23.5; **geen VM-acceptatie**)
`rehearsal/rehearsal.sh` (24 PASS, geen FAIL): echte Familie-planner-server met fictief gezin (2 leden, 4 boodschappen, 3 taken) → export → "nieuwe VM" → import → start → **inloggen met hetzelfde wachtwoord en identieke inhoudsvingerafdruk**; bron-DB ongewijzigd; `.secret` identiek; tweede import **geweigerd** (nooit overschrijven); beschadigde export, ontbrekende SHA/sleutel = NO-GO zonder schrijfacties; back-up + `--verify-backup`. HomeHub: echte Core-database met 3 gesimuleerde gebruikers → back-up → import → gebruikerslijst identiek → Core start op de geïmporteerde DB (`/api/v1/health` = ok, v0.11.0) → back-up met het bestaande commando. Verder: `tests/check-apphosting.cjs` ALLES OK; `systemd-analyze security`: beide app-units "2.2 OK"; `systemd-analyze verify`: alleen de verwachte "node/hulpscript bestaat niet" in de bouwcontainer.
**Niet getest**: Proxmox/VM-creatie, Debian 13 + Caddy-pakket, Tailscale Serve/Services, firewall (`nft -c` niet bevestigd), `46-homehub-export.ps1` op Windows (alleen opgesteld), echte gezinsgegevens, iPhone/PWA, Google/Microsoft/HA-koppelingen (alleen `.secret`-behoud bewezen), RAM-gebruik onder echte belasting.

## 5. Risico's en onbewezen aannames
Updatecentrum werkt niet op Linux (zie §1.2); Debian-Caddyversie onbekend; Tailscale Services/aparte certificaten onbevestigd; twee apps op één host = zwakkere cookie-isolatie; HA-token voor HomeHub moet nieuw worden aangemaakt (oude intrekken) en hoort bij voorkeur achter de leesproxy; schijfruimte VM 103 (10–20 GB) is een schatting; één schrijvende instantie tegelijk is een discipline, geen techniek.

## 6. Pakketten en handelingen
Code-tarballs (lokaal gebouwd, niet gecommit): Familie planner `0081fdb3997e4f587f22e59aefe3b596d4e6ea51`, HomeHub `127384403662694fa976a501e534b9316f1bb8e4` — SHA-256 in `docs/SHA256SUMS-bronnen.txt` (tarballs worden op verzoek of uit de checkouts opnieuw gebouwd met `git archive`).
**Alleen voor Eelco:** (1) akkoord op VM 103 + RAM (1 of 2 GB); (2) bestaande cloud-init-template-ID en vrije VM-ID aanleveren; (3) per apparaat HomeHub-instellingen exporteren; (4) beslissen over Updatecentrum-op-Linux (handmatig of nieuwe uitvoerder); (5) Tailscale-keuze (Services/twee nodes/één node), ACL; (6) nieuw HA-token (0600) aanmaken en oud intrekken; (7) offsite back-upbestemming; (8) PRODUCTION_GO.
**Voor ChatGPT:** (a) is "nooit overschrijven + import vóór eerste start + `.secret` verplicht" voldoende dataverliesbescherming? (b) acceptabel dat de update-agent op Linux niet bestaat? (c) cookie-isolatie-keuze; (d) VM-grootte 1 vs 2 GB; (e) reikwijdte van de back-upcontrole zonder offsite.
