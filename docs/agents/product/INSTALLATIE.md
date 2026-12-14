# Product Agent — eenvoudige installatiehandleiding (publieke repositories, lokaal rapport)

**Status: voorbereid, niet geïnstalleerd.** Reviewoordeel: GO MET OPMERKINGEN voor publieke lokale rapportage. De agent leest alleen GitHub (GET), schrijft alleen lokale bestanden, gebruikt geen betaalde AI-provider en stuurt niets naar GitHub of derden.

## Wat je krijgt
Een wekelijks Nederlandstalig rapport (`output/product-report-JJJJ-MM-DD.md`) met: een **Overzicht** (feitelijke GitHub-status · voorgestelde werkzaamheden · afhankelijkheden · benodigde goedkeuring · onbevestigde aannames), voortgang per repository (HEAD, open PR's, release, bovenste statuskop, wijzigingen sinds vorig rapport) en achterstallige PR's en statusdocumenten.

## Installeren (5 minuten, elke computer met Node 22)
1. `git clone https://github.com/eelbrethouwer-jpg/energiehuis_card && cd energiehuis_card`
2. Kopieer `agent/product/config.example.json` naar `product.json` en pas `repositories` aan (alleen `eigenaar/naam` van **publieke** repositories; laat `includePrivate` op `false`).
3. Eenmalig proefrapport: `node agent/product/run.cjs once product.json` — lees `output/`.
4. Blijvend: `node agent/product/run.cjs start product.json` (controleert elk uur of het rapport verouderd is; standaard wekelijks, `intervalHours` 168).

Zonder token geldt de GitHub-limiet van 60 aanvragen per uur; de agent wacht bij een limiet tot de hersteltijd. **Geen token nodig** voor publieke repositories.

### Automatisch starten
- **Linux (systemd, gebruikersdienst):** `~/.config/systemd/user/product-agent.service` met `ExecStart=/usr/bin/node /pad/energiehuis_card/agent/product/run.cjs start /pad/product.json`, `Restart=on-failure`, `WorkingDirectory=/pad/energiehuis_card`; daarna `systemctl --user enable --now product-agent`.
- **Windows:** Taakplanner → "Bij aanmelden" → programma `node.exe`, argumenten `agent\product\run.cjs start product.json`, "Beginnen in" de repositorymap.

## Betrouwbaarheid (code- en testbewijs)
| Onderwerp | Gedrag | Test |
|---|---|---|
| Scheduler | elk uur check; een herstart slaat geen week over (`lastReportAt` in `product-state.json`) | `product-agent.test.cjs`, `herstel2-quality-product` |
| Retries | 2 herhalingen bij voorbijgaande fouten, daarna 1-2-4-8-24 uur wachttijd per repository, ook na herstart | idem |
| Rate limits | bij een limiet wordt tot de hersteltijd niets opgevraagd; laatste geslaagde gegevens staan als "Verouderd" | idem |
| Rapportopslag | atomisch schrijven; vorig rapport blijft staan bij totale uitval; beschadigde opslag wordt hersteld met behoud van het origineel (`.invalid-/.corrupt-`), onbekend schema blijft onaangeroerd | `herstel4.test.cjs` (CORE-03) |
| Privacy | privé of onbekende zichtbaarheid → niet bij naam, niet opgeslagen, tenzij `includePrivate` | `remediation-product`, `herstel3` |
| Onvertrouwde tekst | titels/statusregels worden ontdaan van opmaak/links en tussen « » gezet; geen opdrachten | `remediation-product` |

## Wat het rapport niet weet (bewust)
- Reviewstatus (GO/NO-GO), CI-uitslag en eigenaarsbesluiten worden **niet** uit GitHub gelezen: reviewblokkades zijn dus een aanname, geen feit.
- Afhankelijkheden zijn alleen afgeleid uit `#nummer` in PR-titels.
- Roadmaps worden niet inhoudelijk vergeleken; alleen de bovenste kop wordt getoond.
Een volgende stap (alleen na jouw akkoord): PR-reviews en checks lezen via de GitHub-API (alleen GET) zodat blokkades feitelijk worden.

## Terugdraaien
Proces stoppen en de map `output/` verwijderen. Er is niets gewijzigd in GitHub, Home Assistant of de repositories.
