# 9. Rollbackplan

| Moment | Terugdraaien |
|---|---|
| Vóór Proxmox-installatie (fase 1–4) | Niets gewijzigd; stop. |
| Tijdens/na installatie, HA nog niet gemigreerd | Proxmox-SSD los, Windows-schijf weer aansluiten → oude situatie; VMware-HA ongewijzigd. |
| HA op Proxmox maar instabiel | Proxmox-HA-VM stoppen (`qm stop <vmid>`), Windows-schijf terug (of VMware-HA blijft staan zolang 24 u parallel — niet tegelijk dezelfde apparaten/IP actief). |
| Dev-VM/Tailscale probleem | VM stoppen (`qm stop`), `tailscale down`, SSH-key/ACL intrekken; productie onaangetast. |
| Achteraf | Tokens intrekken (04 §intrekken); back-ups blijven staan; **niets verwijderen zonder Eelco**. |

Rollback-GO: alleen Eelco. Windows-schijf pas hergebruiken/formatteren na 14 dagen stabiel én bevestigde back-ups.
Let op: HA niet dubbel actief (zelfde Zigbee-dongle / dubbele integraties / Alfen-/GoodWe-verbinding) — oude HA uit vóór nieuwe aan.
