# 8. Testplan

## A. Vooraf (in container, uitgevoerd)
`node tests/check-scripts.cjs` — syntax, verboden patronen (mkfs/wipefs/sgdisk/dd/`qm destroy`/`rm -rf /`), geen hardgecodeerde tokens, dry-run-standaard, JSON/YAML-validiteit, (optioneel) PowerShell-parser.

## B. Op de hardware (morgen; **niet uitgevoerd**)
| ID | Test | Methode | Verwacht |
|---|---|---|---|
| T1 | HA draait stabiel op 2 GB | `12 --rol host`, HA-geheugen 2 u | Geen OOM, swap laag |
| T2 | Energiehuis/HomeWizard/GoodWe/Zonneplan/Alfen | Handmatig in HA | Entiteiten live |
| T3 | Automations | Logboek 24 u | Geen fouten |
| T4 | VM's geïnventariseerd | `03` | Lijst klopt |
| T5 | Proxmox + SSH via Tailscale vanaf iPhone (mobiele data) | iPhone | Verbinding OK |
| T6 | Claude Code via iPhone | Remote Control | Sessie zichtbaar |
| T7 | Codex remote | **Te valideren** | Zie 04 |
| T8 | Gelijktijdig Claude+Codex | twee worktrees, build+test | Geen conflicts |
| T9 | Build/test/Playwright-screenshots | Dev-VM | Screenshot gemaakt |
| T10 | Geen handmatig terminal-kopiëren | Workflow-observatie | OK |
| T11 | Herstel na herstart | Reboot host + stekker eruit | VM's + service terug |
| T12 | Prod-toegang geblokkeerd | `10` | HA niet bereikbaar uit dev |
| T13 | Monitoring | `11` CSV | Samples aanwezig |
| T14 | Back-up/restore | `13` | Restore-VM start |
| T15 | Rollback mogelijk | Windows-schijf aansluiten (alleen op verzoek) | Windows start |
