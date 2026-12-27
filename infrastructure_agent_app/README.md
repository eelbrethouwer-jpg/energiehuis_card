# Infrastructure Agent (BETA, alleen lezen)

Beoordeelt de Proxmox-server op basis van sensoren in Home Assistant: feiten, voorspellingen, capaciteit voor AI-werk, stroomverbruik en voorbereide voorstellen. Voert niets uit en heeft geen toegang tot Proxmox.

Vereist de integratie *Proxmox VE Custom* met entiteit-ID's "Extended" en voorvoegsel `pve`. Installatie en rollback: `docs/infrastructuur/INSTALLATIE-EN-ROLLBACK.md`.

| Optie | Betekenis |
|---|---|
| `ha_token` | langdurig token van een gebruiker zonder beheerrechten |
| `vms_json` | per VM een naam en `expected`: `on` (hoort aan), `off` (hoort uit) of `any` (wisselend) |
| `publish_status` | schrijft `/share/infrastructure_agent/status.json` voor het dashboard |
| `evening_start` | begin van de avondrun |
| `backup_max_age_hours` | na hoeveel uur een back-up te oud is; pas aan op je eigen schema |
| `power_entity`, `energy_entity` | gemeten verbruik van een slimme stekker |
| `estimated_idle_watt`, `estimated_max_watt` | alleen voor een schatting |
| `ignored_advice` | advies-ID's die je niet wilt zien, gescheiden door komma's |
