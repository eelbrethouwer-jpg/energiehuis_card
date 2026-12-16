# Werkstroom D — ProxMenux: technische beoordeling (16-12-2026)

**ProxMenux is niet geïnstalleerd en niet uitgevoerd.** Beoordeeld: een ondiepe kloon van `MacRimi/ProxMenux` op commit `40b5874964256746a23687c77d9146e79bf6ebab` (versie 1.2.9, 16-12-2026), alleen gelezen. Niet beoordeeld: de website/documentatie (`proxmenux.com`, niet bereikbaar), releasebestanden/handtekeningen, uitvoering op Proxmox 9 (geen toegang tot de server).

## 1. Wat het is
Menugestuurde CLI (`menu`, bash/whiptail) plus webdashboard "ProxMenux Monitor" voor post-installatie, back-up/herstel en gezondheidsmonitoring. Onderdelen in de repo: post-install (repos, banner, journald, sysctl, log2ram, zram, …), back-up (host-back-up, geplande vzdump, hook), opslag, GPU/TPU, LXC/VM-hulpen, netwerk, `fail2ban`/`lynis`-installers, USB/IP, OCI-containers (Proxmox ≥ 9.1), een catalogus van "helper scripts" (extern), noodherstel.
Omvang: 4.804 bestanden, repo 428 MB (bevat voorgebouwde AppImages van 60 MB per architectuur). Licentie GPL-3.0.

## 2. Bevindingen (uit de code)
| Onderwerp | Bevinding | Gevolg voor ons |
|---|---|---|
| **Installatie** | Aanbevolen: `bash -c "$(wget -qLO - …/main/install_proxmenux.sh)"` — **ongepinde** `main`, als root. Het script (1.096 regels) installeert `dialog`, `curl`, `jq` e.a., kloont de repository naar `/tmp`, kopieert naar `/usr/local/share/proxmenux` en `/usr/local/bin/menu` | Nooit `wget|bash` op de host. Eerst beoordelen op een vaste commit (script `14-proxmenux-review.sh` doet dat zonder uit te voeren) |
| **Monitor-dashboard** | Standaard onderdeel van de installatie; **systemd-service als `User=root`**, poort **8008**, HTTP; voorgebouwde AppImage (60 MB) met Flask-server; integriteit via een `.sha256` **uit dezelfde repository** (corruptiecontrole, geen authenticiteit) | Een root-webdienst op de hypervisor is een flink aanvalsoppervlak. Authenticatie bestaat (wachtwoord, JWT, 2FA) maar kan bij eerste start **geweigerd** worden (`declined`/open modus) |
| Netwerkverbindingen | `raw.githubusercontent.com`, `github.com`/`api.github.com`, `proxmenux.com`, `macrimi.github.io`, `cdn.jsdelivr.net`, Proxmox-repo's, Debian-mirrors; catalogus haalt scripts extern op. **Geen telemetrie gevonden** in bash/Python/JSON (alleen woorden in beschrijvingen) — **niet** voor de webfrontend geverifieerd | Vereist uitgaand internet vanaf de host; externe scripts runtime-opgehaald = supply-chain-risico |
| Wijzigingen aan de host | Post-install past o.a. repository-bestanden, APT-gedrag, journald, logrotate, systeemlimieten, kernel/sysctl (geheugen, netwerk), bashrc, log2ram, ZFS-autotrim, persistente netwerknamen aan; elk met `register_tool` en een omkeerfunctie in `uninstall-tools.sh` | Veel wijzigingen tegelijk aan een host met productie-HA: **niet** "alles toepassen" |
| Updates | `update_post_install_function.sh`, update van Monitor via release/AppImage; "alleen de laatste versie krijgt beveiligingsupdates" (SECURITY.md) | Onderhoud blijft nodig; geen LTS |
| Compatibiliteit PVE 9 | Changelog 1.2.9: werkt op Proxmox VE 9.2.33+; OCI-beheer vanaf 9.1; oudere documenten in de repo noemen PVE 9 nog als niet-compatibel (verouderd) | Ziet er compatibel uit; **niet getest** op onze host |
| Back-up | Host-back-up (config), geplande vzdump-jobs, restore met rollbackplan, PBS-documentatie | Overlapt standaard Proxmox |
| Resourcegebruik | Menu: verwaarloosbaar. Monitor: Flask + Node-frontend, geschat ~100–300 MB RAM (**niet gemeten**) | Bij ≈ 4,5 GB vrij acceptabel, maar niet gratis |

## 3. Toegevoegde waarde tegenover standaard Proxmox
Standaard Proxmox VE heeft al: geplande back-ups (vzdump) met meldingen, e-mail/webhook-notificaties, gezondheids- en resourcegrafieken, `pveam`, SMART-/opslagbeheer in de UI. ProxMenux voegt vooral **gemak** toe (eenmalige post-install-tweaks, menu's, helper-scripts). Voor ons doel (HA-VM stabiel houden, back-ups, monitoring) is de **winst klein** en het risico (root-dashboard, brede systeemwijzigingen, externe scripts) **groter dan de winst**.

## 4. Alternatieven binnen standaard Proxmox (aanbevolen)
(1) Geplande vzdump-back-ups naar aparte opslag met retentie en notificatie (zie `13-backup-restore-validation.sh`). (2) Proxmox-notificaties naar e-mail/Telegram-webhook. (3) Ingebouwde grafieken + onze `11-capacity-monitoring.sh`. (4) Handmatig alleen de enkele tweak die we echt willen (bv. no-subscription-repo, journald-limiet). (5) Optioneel later: Proxmox-metrics naar een eigen Grafana in de dev-VM (kost RAM).

## 5. Voorstel (GO/NO-GO)
**NO-GO voor installatie op de productiehost nu.** **GO voor een proefinstallatie later in een wegwerp Proxmox 9-VM** (nested, bijv. 4 GB) of op een host zonder productie — dat vergt RAM die er nu niet is; dus alleen na de capaciteitsmeting of op andere hardware.
### Installatievoorstel (uitsluitend op een testhost, niet productie)
1. `14-proxmenux-review.sh --ref <vaste-commit>` op de dev-VM; sha256 en regels vastleggen; handmatig lezen. 2. Testhost: snapshot/back-up eerst. 3. Installeren vanuit de **lokale, gecontroleerde kopie** (geen `wget|bash`), Monitor **niet** installeren of direct met authenticatie + 2FA en alleen via Tailscale (nooit op een publiek adres), service niet als root indien aanpasbaar. 4. Alleen losse tools kiezen, geen "alles". 5. Firewall: poort 8008 niet openzetten buiten Tailscale.
### Testplan
(a) `menu` start, geen netwerkverkeer naar onbekende hosts (`ss -tp`/firewall-log). (b) Elke gekozen tweak: vooraf-/nadien `diff` van `/etc`; `pveversion`; HA-VM-start/stop blijft werken. (c) Monitor: poort alleen op tailscale0; wachtwoord+2FA; geen anonieme eindpunten (`curl` zonder token → 401). (d) Back-up + restore met `13-backup-restore-validation.sh`. (e) Geheugen/CPU na 24 u (`11-capacity-monitoring.sh`).
### Rollbackplan
`uninstall-tools.sh` per tool (door ProxMenux zelf geregistreerd), `systemctl disable --now proxmenux-monitor`, `/usr/local/share/proxmenux` en `/usr/local/bin/menu` verwijderen, VM-snapshot/vzdump-restore van de testhost. Op een productiehost zou dit **geen volledige** rollback garanderen (sommige sysctl-/repo-wijzigingen blijven); daarom NO-GO op productie.
**Risico's/onzekerheden:** niet uitgevoerd; frontend op telemetrie niet onderzocht; releases niet gecontroleerd; werking op Proxmox 9 op onze hardware onbekend.
