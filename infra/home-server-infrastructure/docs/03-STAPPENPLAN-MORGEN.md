# 4. Uitvoerbaar stappenplan voor morgenochtend (di 15-12-2026)

Elke stap: eerst dry-run, dan pas `--uitvoeren`. Stop bij elke FOUT/NO-GO en bel/meld; ga nooit "even door".

## Voor je begint (Windows, 15 min) — GO/NO-GO 1
1. `powershell -ExecutionPolicy Bypass -File scripts\01-windows-inventory.ps1` (read-only) → deel het rapport (bevat geen wachtwoorden).
2. Maak back-ups (zie 09-HANDELINGEN-EELCO) en draai `scripts\02-windows-backup-check.ps1` met de vier paden. **Exit 0 = GO, 2 = NO-GO.**
3. Noteer het merk/model/serienummer van de **doel-SSD**. Onduidelijk = NO-GO.

## Installatie Proxmox — GO/NO-GO 2 (alleen Eelco)
4. Zet Windows-schijf los (kabel eruit). Boot van Proxmox-USB, kies de doel-SSD, ext4/LVM-thin, vast IP, wachtwoord via wachtwoordmanager.
5. BIOS: *Restore on AC Power Loss* = Power On. Test later met stekker eruit.

## Host (Bash, op Proxmox-shell)
```
cp config/hsi.env.example config/hsi.env   # vul alles zelf in, geen wachtwoorden erin
bash scripts/03-proxmox-inventory.sh
bash scripts/04-proxmox-setup.sh            # dry-run, lees uitvoer
bash scripts/04-proxmox-setup.sh --uitvoeren
bash scripts/13-backup-restore-validation.sh --help
```
## Home Assistant — GO/NO-GO 3
6. `bash scripts/05-homeassistant-vm.sh --image <pad> --sha256 <hash>` (dry-run → `--uitvoeren`). Herstel HA-back-up, controleer integraties (zie 05-TESTPLAN §HA). **Oude HA blijft staan tot ≥ 24 u stabiel.**
7. `13-backup-restore-validation.sh --uitvoeren`: bewijs dat een restore werkt.

## Remote toegang + dev (alleen als HA stabiel)
8. `06-development-vm.sh`, `07`, `08`, `09` (telkens dry-run eerst). Daarna handmatig: `tailscale up`, `claude auth login`, `codex login` (zie 04).
9. `10-security-validation.sh` moet 0 FOUT geven; `12-acceptance-tests.sh`.
10. `11-capacity-monitoring.sh --uitvoeren` start de 14-daagse meting.

## Stoppen en terugdraaien
Zie `07-ROLLBACK.md`. Beslissing "terug" ligt altijd bij Eelco.
