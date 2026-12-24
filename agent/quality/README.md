# Quality Agent 0.3.0

Test een exacte commit in een wegwerpmap en schrijft het bewijs naar `output/`.

```
node agent/quality/run.cjs once mijn-config.json energiehuis_card --without-isolation
node agent/quality/run.cjs verify mijn-config.json
```

- Oordeel: `GO` (alles geslaagd), `NO_GO` (mislukt of tijdslimiet), `INCOMPLETE` (niet uitgevoerd, niet te starten, wisselvallig of meer overgeslagen dan toegestaan). Niet uitgevoerd is nooit geslaagd.
- `node-test` vraagt een complete, kloppende samenvatting (tests = pass + fail + skipped + cancelled + todo). Per commando: `allowedSkips` (standaard 0) en `minTests`. In de voorbeeldconfiguratie mag de UTC-suite 2 zomertijdtests overslaan; die draaien in de Amsterdam-suite.
- Een `GO` zegt dat deze controles slaagden, niet dat de geteste code betrouwbaar is: code kan haar eigen testuitvoer beïnvloeden.
- Een mislukt commando wordt één keer herhaald vanaf een verse kopie van de schone checkout; slaagt het dan, dan is het `flaky`. Is de bron intussen gewijzigd, dan is het `error`.
- Iedere controle krijgt een eigen kopie: commando's delen geen bestanden. Een voorbereidende stap hoort in hetzelfde commando.
- Een oordeel wordt alleen hergebruikt in de container met dezelfde commit, commando's, regels, host en image-digest. Op de host wordt altijd opnieuw getest.
- Uitvoer wordt ontdaan van besturingstekens en herkenbare of aan de agent bekende geheimen, en afgekapt. Onbekende persoonsgegevens worden niet gegarandeerd herkend.
- Zet de tijdzone via `env` in de configuratie. Vanuit Git Bash op Windows komt `TZ=Europe/Amsterdam node …` niet bij Node aan (alleen `UTC`).
- Commando's komen uit jouw configuratie, niet uit de geteste repository.
## Kandidaten beoordelen
```
node agent/quality/run.cjs candidates mijn-config.json
```
Neemt de niet-samengevoegde branches met de voorvoegsels uit `candidates.prefixes` (standaard jonger dan 14 dagen, hoogstens 5) en doet per branch:

- **Samenvoegen met de basis** en het resultaat testen. Conflicten geven `NO_GO`.
- **Toeschrijven:** mislukt een controle, dan draait dezelfde controle op de basis alleen: nieuw door de kandidaat, of al kapot.
- **Verzwakte tests:** verwijderde testbestanden, nieuwe `skip`/`only`/`todo` of minder `test(`/`it(`-declaraties maken van `GO` een `INCOMPLETE`. Gewijzigde testconfiguratie wordt vermeld.

Alleen in de afgeschermde worker; nooit op de host. De controle op verzwakte tests leest tekst: een alias voor `test`, afgezwakte asserties of een gewijzigd testscript buiten de bekende paden ziet zij niet. Dit is geen codereview.

## Uitvoering en afscherming

- Standaard draait er **niets**. Zonder afgeschermde worker weigert de agent, tenzij je bij `once` zelf `--without-isolation` meegeeft. Dat is **geen sandbox**: de tests draaien dan met jouw gebruikersrechten en netwerk. Alleen voor code die je vertrouwt.
- Afgeschermde worker: `"isolation": {"provider": "container", "runtime": "docker", "image": "node@sha256:<digest>"}`. De container krijgt geen mounts, geen netwerk, een alleen-lezen rootbestandssysteem, een niet-rootgebruiker en limieten voor CPU, geheugen, processen en opslag. De checkout gaat als tar-stroom naar binnen. Het image moet al lokaal staan en `git` en `tar` bevatten.
- Vóór iedere ronde draaien proeven in de container: hostbestand lezen, op de host schrijven, omgevingsgeheim zien, netwerk bereiken, root zijn, limieten. Faalt er één of ontbreekt de runtime, dan stopt de agent.
- Gebruik de runtime bij voorkeur in een wegwerp-VM zonder productiegegevens. De proeven vertrouwen de runtime zelf.
- Met echte Docker 29 beproefd (cgroup v1, image `node:22-bookworm`): de proeven slagen en de volledige suite van deze repository draait in de container. **Niet aangetoond:** podman, cgroup v2 en een wegwerp-VM. Draai daarom op de doelmachine eerst `verify`.
- `start` (elk uur) vraagt `allowUnattended: true` **en** geslaagde proeven, en blijft uit tot de eigenaar akkoord geeft.
- Mergt, pusht en plaatst niets. Geen koppeling met TestLab.
