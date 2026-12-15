# 11. Aansluiting van HomeHub (publiek commandocentrum) op de Proxmox-migratie

Het volledige ontwerp en plan staan in de HomeHub-repo, branch `claude/openbaar-maken-voorbereiding`: `docs/publiek/02-HOSTING-VERGELIJKING.md`, `03-ONTWERP-VEILIGE-OPDRACHTEN.md`, `04-IMPLEMENTATIEPLAN.md`. Hier alleen de raakvlakken met deze infra-map.

| Onderwerp | Afspraak |
|---|---|
| iPhone-prioriteit | Fase H1 = infra-fase 14: Claude Remote Control (`systemd/claude-remote-control.service`) + SSH via Tailscale + tmux. Geen publieke infrastructuur nodig. |
| Waar draait wat | Hub-worker (later) = klein proces in **dev-VM 102** onder een eigen account; **niet** op HAOS-VM 101 en **niet** op de Proxmox-host. Alleen uitgaand HTTPS. |
| Netwerk | Geen nieuwe inkomende poorten (UFW blijft alleen `tailscale0:22`). Dev-VM houdt geen route naar HA (`10-security-validation.sh`). |
| RAM (12 GB) | HomeHub-VM (104) en agent-VM (103) passen **niet** tegelijk naast HA + dev. Publieke edge staat in de cloud en kost lokaal geen RAM; worker < ~200 MB (schatting, niet gemeten → `08-CAPACITEIT.md`). |
| Kill-switch | `/etc/hsi/hub-worker.disabled` (bestand aanwezig = worker voert niets uit). Toe te voegen aan `10-security-validation.sh` zodra de worker bestaat. |
| Geheimen | Worker-sleutel en pinned passkey-publieke sleutel in een 0600-bestand van het worker-account; nooit in repo of omgeving. |
| Wat NIET | Geen Cloudflare Tunnel naar de VM's, geen Tailscale Funnel, geen betaalde diensten, geen Actions. |
