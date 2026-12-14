# 3. Definitief technisch migratievoorstel — 17 fasen met GO/NO-GO

Algemeen: onvoldoende geverifieerde back-up of onduidelijke doelschijf = **NO-GO, altijd**. Alleen Eelco geeft GO per fase.

| # | Fase | Doel / handeling | GO-criterium | NO-GO → |
|---|---|---|---|---|
| 1 | Inventaris | `01-windows-inventory.ps1` (read-only): RAM, CPU (VT-x), schijven, NIC, USB, VM's | Rapport compleet, VT-x aan, RAM ≥ 8 GB (bevestigd: 12 GB) | Stop; hardwareadvies |
| 2 | Back-up | HA volledige back-up (+ buiten de ASUS), VMware-VM-mappen gekopieerd, configs | `02-windows-backup-check.ps1` exit 0 | Stop, niets aanraken |
| 3 | Restore-bewijs back-up | HA-back-up lijst/`tar -tf` leesbaar; mapkopie-hash steekproef | Gelezen & hash OK | Stop |
| 4 | Doelschijf | Aparte SSD eenduidig geïdentificeerd (model/serie/grootte); Windows-schijf losgekoppeld | Eelco bevestigt model+serienr | Stop |
| 5 | Proxmox-installatie (handmatig, USB-stick) | Installer, ext4/LVM-thin, vast IP, Eelco kiest wachtwoord | Web-UI bereikbaar | Windows-schijf terugplaatsen |
| 6 | Host-basis | `03` inventaris, `04 --uitvoeren`: updates, autostart na stroomuitval (BIOS: *Restore on AC power loss* = Power On), bridge `vmbr1` | `03` zonder FOUT | Rollback 07 |
| 7 | Back-uplocatie | Back-upstorage ≠ systeemschijf; `13` droogtest | Storage zichtbaar, ruimte genoeg | NO-GO |
| 8 | HAOS-VM | `05` (image + sha256 verplicht), import back-up, start; USB passthrough indien nodig | HA start, integraties groen | HAOS-VM uit, VMware-HA terug |
| 9 | HA-validatie | Acceptatie HA: Energiehuis, HomeWizard, GoodWe, Zonneplan, Alfen, automations, 2 GB stabiel | Alles groen ≥ 2 u | Terug naar oude HA (VMware/Windows-schijf) |
| 10 | Restore-test | `13`: vzdump + `qmrestore` naar test-VMID (netwerk gekoppeld los) | Restore start, `zstd -t` OK | NO-GO op latere fasen |
| 11 | Tailscale + SSH | `09`: SSH key-only, UFW alleen tailscale0, `tailscale up` handmatig | iPhone → SSH werkt, geen publieke poort | Verwijder tailscale, terug |
| 12 | Dev-VM | `06`: cloud-init template, clone op `vmbr1`, ≥ 4 GB (6–8 aanbevolen) | VM start, HA onbereikbaar vanuit dev (`10`) | VM stoppen |
| 13 | Dev-bootstrap | `07` + `08`: accounts zonder sudo, Node, tools; **inloggen handmatig** | `10` zonder FOUT | Rollback |
| 14 | Remote AI | Remote Control (tmux/systemd), Codex-remote (te valideren), iPhone-test | Zie 04 + 12 | Alleen SSH via Tailscale blijft |
| 15 | Agent Engine | **NIET morgen.** Pas na onafhankelijke vrijgave Energy Agent | — | — |
| 16 | Capaciteitsmeting | `11` timer, 14 dagen | CSV groeit, geen OOM | Advies 08 |
| 17 | Acceptatie & afsluiting | `12` + checklist, restore na reboot | Alle punten OK | Rollback-besluit door Eelco |

Windows-schijf blijft **ongewijzigd en losgekoppeld bewaard** tot fase 17 én 14 dagen stabiel.

**Aanvulling na bevestigde specs (12 GB, A10-9700):** fase 12 dev-VM = 6 GB / 2 vCPU; fase 15 agent-VM blijft NO-GO op RAM; extra vóór fase 5: memtest86+ (aanbevolen), SVM-Mode aan, alle drie de schijven identificeren (model/serienr/SMART). Zie `01-ARCHITECTUURREVIEW.md` §4.
