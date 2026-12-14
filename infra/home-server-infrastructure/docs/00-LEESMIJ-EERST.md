# ASUS → Proxmox + AI Development Platform — LEES MIJ EERST

Voorbereiding gemaakt op 14-12-2026 voor de geplande migratie van dinsdag 15-12-2026.

## Wat is er daadwerkelijk gedaan, wat alleen voorbereid, wat moet morgen nog worden gevalideerd

| Status | Onderdeel |
|---|---|
| **UITGEVOERD (in de bouwcontainer, niet op de ASUS)** | Syntaxiscontrole (`bash -n`, PowerShell-parser, JSON/YAML-validatie) van alle scripts/configs; echte run van `capacity-sample.sh` + `capacity-report.py` (CSV + rapport klopt); read-only run van `03-proxmox-inventory.sh` (1 verwachte FOUT: geen vmx/svm in container); dry-run van `04` en `05` (stoppen correct: geen `pveversion`/`qm`); `tests/check-scripts.cjs` (zie 05-TESTPLAN) |
| **ALLEEN VOORBEREID (nooit gedraaid op echte hardware)** | Alle PowerShell-scripts (alleen parser-check, **niet** op Windows gedraaid), scripts 04–10, 12, 13, systemd-unit, cloud-init, Tailscale-ACL, beheerde Claude-instellingen, Codex-config |
| **MORGEN TE VALIDEREN** | Alles wat Proxmox, VMware, Windows, Tailscale, HAOS, Remote Control op de ASUS betreft; Codex-remote en ChatGPT↔Codex-reviewflow (officiële Codex-documentatie was vanuit de bouwcontainer **niet bereikbaar**); config-sleutels van Codex; of branch protection AI-merges blokkeert; werkelijke RAM/CPU/SSD van de ASUS |
| **NIET GEDAAN (bewust)** | Geen migratie, geen wijziging aan de huidige server of bestaande apps, geen GitHub Actions, niets gemerged/gereleased, geen betaalde diensten, geen fysieke apparaten aangestuurd |

## Niet-bereikbare bronnen (geen aannames daaruit!)
- `developers.openai.com` en `docs.anthropic.com` werden door de proxy geblokkeerd → Codex-gedrag (remote, plan-limieten, config-sleutels) is **niet** officieel geverifieerd; alleen de README's op github.com/openai/codex zijn gelezen.
- Plan-limieten van ChatGPT Plus / Claude Pro zijn **niet** geverifieerd (wijzigen vaak); controleer morgen in de officiële accountpagina's.
- De werkelijke hardware van de ASUS is onbekend tot `01-windows-inventory.ps1` is gedraaid.
- Bestaande repo's `Familie-Planner`, `Douglas-designer`, `HomeHub`, `ai-ideeenradar` zijn niet geïnspecteerd. Er is geen bestaande infra-repo gevonden.

## Leesvolgorde
1. `01-ARCHITECTUURREVIEW.md` (kritiek + alternatieven + besluit)  2. `02-MIGRATIEVOORSTEL.md` (17 fasen, GO/NO-GO)  3. `03-STAPPENPLAN-MORGEN.md`  4. `09-HANDELINGEN-EELCO.md`  5. `04-EXTERNE-AI-TOEGANG.md`  6. `06-AUTORISATIEMATRIX.md`  7. `05-TESTPLAN.md`, `07-ROLLBACK.md`, `08-CAPACITEIT.md`  8. `10-OVERDRACHT.md`.

## Gouden regels
- Alle scripts zijn **dry-run tenzij `--uitvoeren`**. Geen script formatteert of wist schijven.
- Onvoldoende geverifieerde back-up, of onduidelijke doelschijf = **altijd NO-GO**.
- Windows-schijf blijft onaangeroerd (fysiek loskoppelen tijdens installatie) = rollback in minuten.
