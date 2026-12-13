# Quality Agent 0.1

Test een exacte commit in een wegwerpmap en schrijft het bewijs naar `output/`.

```
node agent/quality/run.cjs once mijn-config.json energiehuis_card --without-isolation
node agent/quality/run.cjs verify mijn-config.json
```

- Oordeel: `GO` (alles geslaagd), `NO_GO` (mislukt of tijdslimiet), `INCOMPLETE` (niet uitgevoerd, niet te starten of wisselvallig). Niet uitgevoerd is nooit geslaagd.
- Een mislukt commando wordt één keer herhaald; slaagt het dan, dan is het `flaky`.
- Dezelfde commit met dezelfde commando's houdt zijn oordeel (`--force` draait opnieuw).
- Zet de tijdzone via `env` in de configuratie. Vanuit Git Bash op Windows komt `TZ=Europe/Amsterdam node …` niet bij Node aan (alleen `UTC`), waardoor zomertijdtests stil worden overgeslagen.
- Commando's komen uit jouw configuratie, niet uit de geteste repository.
## Uitvoering en afscherming

- Standaard draait er **niets**. Zonder afgeschermde worker weigert de agent, tenzij je bij `once` zelf `--without-isolation` meegeeft. Dat is **geen sandbox**: de tests draaien dan met jouw gebruikersrechten en netwerk. Alleen voor code die je vertrouwt.
- Afgeschermde worker: `"isolation": {"provider": "container", "runtime": "docker", "image": "node@sha256:<digest>"}`. De container krijgt geen mounts, geen netwerk, een alleen-lezen rootbestandssysteem, een niet-rootgebruiker en limieten voor CPU, geheugen, processen en opslag. De checkout gaat als tar-stroom naar binnen. Het image moet al lokaal staan en `git` en `tar` bevatten.
- Vóór iedere ronde draaien proeven in de container: hostbestand lezen, op de host schrijven, omgevingsgeheim zien, netwerk bereiken, root zijn, limieten. Faalt er één of ontbreekt de runtime, dan stopt de agent.
- Gebruik de runtime bij voorkeur in een wegwerp-VM zonder productiegegevens. De proeven vertrouwen de runtime zelf.
- **Niet aangetoond:** deze adapter is alleen met een nagebootste runtime getest, niet met echte docker/podman of een VM.
- `start` (elk uur) vraagt `allowUnattended: true` **en** geslaagde proeven, en blijft uit tot de eigenaar akkoord geeft.
- Mergt, pusht en plaatst niets. Geen koppeling met TestLab.
