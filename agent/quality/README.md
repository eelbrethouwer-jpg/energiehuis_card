# Quality Agent 0.1

Test een exacte commit in een wegwerpmap en schrijft het bewijs naar `output/`.

```
node agent/quality/run.cjs once
node agent/quality/run.cjs once mijn-config.json energiehuis_card --force
```

- Oordeel: `GO` (alles geslaagd), `NO_GO` (mislukt of tijdslimiet), `INCOMPLETE` (niet uitgevoerd, niet te starten of wisselvallig). Niet uitgevoerd is nooit geslaagd.
- Een mislukt commando wordt één keer herhaald; slaagt het dan, dan is het `flaky`.
- Dezelfde commit met dezelfde commando's houdt zijn oordeel (`--force` draait opnieuw).
- Zet de tijdzone via `env` in de configuratie. Vanuit Git Bash op Windows komt `TZ=Europe/Amsterdam node …` niet bij Node aan (alleen `UTC`), waardoor zomertijdtests stil worden overgeslagen.
- Commando's komen uit jouw configuratie, niet uit de geteste repository.
- **Geen sandbox.** De tests draaien met jouw gebruikersrechten en netwerk. Tokens en profielmappen worden niet doorgegeven, git gebruikt geen opgeslagen inloggegevens (dus alleen publieke repositories of een lokaal pad). Test alleen code die je vertrouwt.
- `start` (elk uur) staat uit tot `allowUnattended: true`; dat vraagt toestemming van de eigenaar.
- Mergt, pusht en plaatst niets. Geen koppeling met TestLab.
