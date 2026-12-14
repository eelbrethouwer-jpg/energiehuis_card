# 7. Autorisatiematrix

| Actie | AI zelfstandig | Alleen na goedkeuring Eelco |
|---|---|---|
| Repo clonen, branches (`claude/*`,`codex/*`), code schrijven, builds, lokale tests, Playwright-screenshots, PR openen, dev-services, logs, performance, rapport | ✅ | |
| PR mergen, productie-release, productie-DB, HA-configuratie, Proxmox-configuratie, VM's verwijderen, firewallregels, beveiligingsinstellingen, nieuwe admin-rechten, back-ups verwijderen, tokens/rechten uitbreiden | | ⛔ altijd |
| GitHub Actions starten/herstarten | | ⛔ (verboden) |
| Betaalde dienst/API activeren | | ⛔ |

Technische afdwinging: aparte accounts zonder sudo/docker-groep; `/etc/claude-code/managed-settings.json` (root-eigendom, deny-regels); Codex sandbox/approval (te valideren); dev op `vmbr1` zonder route naar HA; GitHub-token zonder admin/Actions; branch protection (te verifiëren); `10-security-validation.sh`. De AI kan eigen rechten niet verhogen (geen sudo; config root-eigendom). Goedkeuring op iPhone: Claude Trusted Devices (zie 04).
