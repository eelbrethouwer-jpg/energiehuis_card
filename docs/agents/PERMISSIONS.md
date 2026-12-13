# Bevoegdheden

Niveau 3: zelfstandig analyseren en acties voorbereiden ter goedkeuring. Niveau 4: zelfstandig handelen binnen technisch afgedwongen grenzen. Geen agent breidt zijn eigen bevoegdheden uit.

| Agent | Niveau |
| --- | --- |
| Energy, Engineering, Construction, Family, Orchestrator | 3 |
| Product, Quality, Pitmaster, Innovation | 4 |

## Energy Agent nu

| Actie | Status | Afdwinging |
| --- | --- | --- |
| HA-toestanden en historie lezen | zelfstandig | alleen GET in `HomeAssistantReader` |
| Eigen geheugen, voorstellen, audit | zelfstandig | tool registry |
| Beoordelen via browser | **uit** tot `approvals_ui: true` | eigen header + JSON, Ingress-gateway of loopback |
| Apparaten bedienen, HA schrijven | niet gebouwd | `physical`/`external_write` geblokkeerd |
| Betaalde AI, data naar buiten | niet gebouwd | `paid`/`data_export` geblokkeerd, geen netwerkcode |

## Ontwikkelagents (Claude Code, Codex, ChatGPT)

Zelfstandig: analyse, ontwikkeling, refactoring, lokale tests, bugfixes, documentatie, roadmap, simulaties, niet-kritieke merges en stabiele niet-kritieke releases (zie `AGENTS.md` §9).

Toestemming van de eigenaar vereist: fysieke aansturing; HA-schrijfrechten; wijzigen van productieautomatiseringen; betaalde AI-API's; externe uitwisseling van persoonsgegevens; destructieve migraties; wijzigingen aan authenticatie/beveiliging; nieuwe externe toegang; kritieke releases; actieve wijzigingen aan HomeHub; onomkeerbare handelingen.
