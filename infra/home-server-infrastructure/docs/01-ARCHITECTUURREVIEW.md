# 1 & 2. Kritische review van de voorgestelde architectuur + alternatieven

## 1. Beoordeling per punt

| Voorstel | Oordeel | Toelichting |
|---|---|---|
| Proxmox bare metal op aparte SSD, Windows-schijf als fallback | **Goed** | Beste terugvalroute. Tijdens installatie de Windows-schijf fysiek loskoppelen: de Proxmox-installer kan anders de verkeerde schijf pakken. |
| VM 101 HAOS 2 GB | **Kan, met kanttekening** | 2 GB is de minimumpraktijk; Energiehuis/HomeWizard/GoodWe/Zonneplan/Alfen + recorder kan krap worden. Meten (zie 08), niet gokken. Hoge prioriteit + autostart. |
| VM 102 AI-dev 4 GB | **Te krap bij gelijktijdig Claude + Codex + Playwright + Docker** | Claude Code vereist officieel ≥ 4 GB voor zichzelf. Chromium (Playwright) ≈ 0,5–1 GB per instantie; builds pieken. Advies: 6–8 GB, of 4 GB alleen als start met swap en meten. |
| 103 Agent Engine 2 GB | **Uitstellen** | Energy Agent staat nog niet vrijgegeven (onafhankelijke review openstaand). Niet morgen aanmaken; ontwerp wel voor. Node-only → onbevoorrechte LXC of aparte gebruiker volstaat. |
| Totaal RAM | **RISICO** | 2 + 4 + 2 = 8 GB gasten + ~1–2 GB Proxmox-host (+ ZFS ARC indien ZFS) = **10 GB minimum realistisch**. Als de ASUS 8 GB heeft: **NO-GO voor 3 VM's**; dan alleen HAOS + (later) dev. Bij 16 GB is het comfortabel. Werkelijke RAM nog onbekend → `01-windows-inventory.ps1`. |
| Tailscale | **Goed** | Uitgaand, geen open poorten. Installeren in dev-VM (en optioneel host); host-installatie vergroot aanvalsoppervlak voor Proxmox → alleen indien nodig (iPhone → Proxmox UI) en dan met ACL-tags. |
| Docker voor dev | **Aanpassen** | `docker`-groep = root-equivalent. Voorstel: rootless Podman/Docker per AI-account (zo ook in script 07). |
| Eén gedeeld AI-account | **Afgeraden** | Aparte accounts/werkmappen voor Claude Code en Codex (git worktrees), geen sudo. |
| Dev en prod op één netwerk | **Afgeraden** | Dev-VM op eigen bridge `vmbr1` (NAT) zonder route naar HAOS; firewallregels (04, alleen geprint). |

## 2. Alternatieven (beter/eenvoudiger)

1. **Gefaseerd (aanbevolen):** morgen alleen Proxmox + HAOS (migratie van HA) + back-up/restore-bewijs. Dev-VM (102) pas als HAOS 24–48 u stabiel draait. Reden: HA is het enige productiesysteem; dev kan elk moment erbij.
2. **Dev-VM eerst op de bestaande VMware** (Ubuntu): bewijst de AI-workflow (Remote Control, Codex, Tailscale) zonder Windows te vervangen. Geen risico voor productie. Eenvoudigste alternatief als er twijfel is over RAM of back-ups.
3. **Dev op aparte (tweedehands) mini-pc** i.p.v. gedeelde ASUS: volledige isolatie van HA, ~€150–250 → alleen na expliciete toestemming (kosten).
4. **LVM-thin/ext4 i.p.v. ZFS** bij ≤ 16 GB RAM: ZFS-ARC eet RAM; voor één SSD is er weinig voordeel.
5. **Agent Engine als gebruiker/systemd-service in de dev-VM** (eerst), pas later eigen LXC/VM — minder RAM, minder beheer.
6. **USB-dongles (Zigbee/Z-Wave)**: controleer in inventaris; USB-passthrough naar HAOS moet vooraf worden bewezen, anders NO-GO voor HA-migratie.

## 3. Besluit (voorstel, Eelco beslist)
- Morgen: fasen 1–10 van `02-MIGRATIEVOORSTEL.md` **alleen bij GO** (back-ups bewezen, RAM ≥ 8 GB, doelschijf eenduidig). 
- Bij RAM < 12 GB: alleen HAOS + minimale dev-VM later; geen agent-VM.
- TestLab/QUALITY-01 blijft **BLOCKER** (geen bewezen isolatie): geen onbeheerde Quality Agent in de nieuwe dev-VM. Codex werkt aan TestLab: niet inhaken.
- HomeHub blijft on hold; alleen ruimte reserveren.
