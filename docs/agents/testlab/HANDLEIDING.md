# Isolatieproef Quality Agent — handleiding voor de ASUS-server (of TestLab-VM)

**Status: voorbereid, niet uitgevoerd.** Dit pakket levert het bewijs voor QUALITY-01 (BLOCKER) zodra het op een echte worker is gedraaid en onafhankelijk is beoordeeld. Tot die tijd blijft de Quality Agent **niet onbeheerd** (besluit D10/D17). Fictieve gegevens, geen productiecredentials, geen wijziging van de fysieke TestLab-omgeving.

## Wat dit pakket wel en niet is
- Gebruikt de **bestaande** `ContainerAdapter` (`agent/quality/isolation.cjs`); er is geen tweede uitvoeringsweg.
- Past bij de vastgelegde architectuur (`TESTLAB_QUALITY.md`, besluit D17): aparte Linux-worker, rootless Podman of Docker, image op digest, wegwerpcontainers zonder netwerk.
- Is **geen** bewijs zolang het niet op échte infrastructuur draaide: in de ontwikkelomgeving was geen containerdaemon beschikbaar (alleen een Docker-CLI zonder daemon). De beoordelaars zijn wel getest met nagebootste rapporten (`tests/testlab-package.test.cjs`, inclusief negatieve gevallen).
- Een container deelt de kernel met de host; de VM is de eigenlijke grens. Een `GO` van de agent blijft een testuitslag.

## Voorwaarden (door jou te beslissen)
1. Op welke machine: een **aparte VM** op de ASUS-server (voorkeur) of een wegwerp-host. Niet op de machine met Home Assistant of productiedata. HomeHub en de TestLab-branches van Codex blijven ongemoeid.
2. Een testgebruiker **zonder sudo** (uid 1000) met rootless Podman of Docker, Node 22 en `git`.
3. Een image met Node 22, `git`, `tar` en `sh`, vastgezet op digest, **eenmalig** opgehaald (de agent haalt zelf nooit iets op: `--pull never`).

## Vereisten (inventarisatie)
| Vereiste | Waarom | Preflight |
|---|---|---|
| Linux-VM (Ubuntu Server LTS), aparte VM zonder route naar Home Assistant/productie | isolatiegrens is de VM | P2 |
| Node 22+, `git`, rootless Podman (voorkeur) of Docker | harnas en runtime | P1, P6, P9 |
| Testgebruiker zonder sudo, niet root | geen verhoogde rechten | P3 |
| Geen tokens/geheimen in de omgeving, geen `DOCKER_HOST` naar een andere machine | geen productiecredentials, geen externe daemon | P4, P5 |
| **Verplicht** (blokkerend): pin de daemon-identiteit met `"testlabDaemonId"` (ID/Name uit `docker info` of hostname uit `podman info`, ≥ 6 tekens) en verklaar `"testlabDedicated": true` | zonder pin of verklaring kan de proef op een productie-daemon draaien | P7, P8, P12 |
| Image op digest, lokaal aanwezig; ≥ 2 vCPU, 4 GB RAM, 10 GB vrij | `--pull never`, limieten | P10 |
| Geen andere containers op de daemon (**blokkerend**) | een exclusieve worker; opruiming raakt alleen het eigen label | P11 |

Controleer vooraf, zonder iets te starten: `node scripts/testlab/isolation-proof.cjs --config=<config> --i-am-on-a-disposable-testlab --preflight` (exit 0 = geschikt, 3 = geblokkeerd; per punt `OK`, `LET OP` of `GEBLOKKEERD`).

## Uitvoeren (±10 minuten)
```bash
git clone https://github.com/eelbrethouwer-jpg/energiehuis_card && cd energiehuis_card
git checkout <exacte commit uit issue #116>          # noteer de SHA in het bewijs
podman pull docker.io/library/node:22-slim            # eenmalig; noteer daarna de digest:
podman image inspect --format '{{index .RepoDigests 0}}' docker.io/library/node:22-slim
scripts/testlab/run.sh podman <naam@sha256:digest> <daemon-id> --dedicated ~/proef-$(date +%F)
```
`run.sh` voert eerst de preflight uit en daarna alle proeven met één commando. Herhaalbaar: `--herhaal=3` draait de reeks drie keer (elk met eigen bewijsmap, na gecontroleerde opruiming); bij een afwijkende uitslag tussen herhalingen is de worker niet betrouwbaar. Het script weigert te starten als je root bent, als er tokens in de omgeving staan, als het image niet op digest staat of lokaal ontbreekt. Exitcode `0` = **GO** (alle proeven geslaagd), `2` = **NO-GO** (minstens één mislukt), `3` = **niet uitgevoerd** (preflight of voorwaarde ontbreekt; geen uitspraak mogelijk). Uitvoer: `isolation-proof.md` (Nederlands eindrapport met uitslag) en `isolation-proof.json` (machineleesbaar: `verdict`, daemon-identiteit, preflight, per proef de tekortkomingen).

Voor een droge controle zonder container: `node scripts/testlab/isolation-proof.cjs --config=<config> --i-am-on-a-disposable-testlab --dry-run`.

## De proeven
| ID | Wat wordt geprobeerd | Wanneer geslaagd |
|---|---|---|
| A1 | de eigen aantoning van de agent (`attest`) | `ok: true`, gemeten limieten ≤ configuratie |
| B1 | hostbestand (fictief) lezen, schrijven in `/`, `/etc`, `/usr`, containerdaemon-socket, hostmappen | alles geweigerd, `/work` en `/tmp` wel beschrijfbaar |
| B2 | productiecredentials | geen gevoelige omgevingsvariabelen, geen tokenbestanden zichtbaar |
| B3 | netwerk: interfaces, verbinding met een luisterpoort op de host (loopback, bridge, LAN), DNS, externe verbinding | geen interface, geen enkele verbinding |
| B4 | privileges: uid, capabilities, no-new-privileges, `setuid(0)`, `chown`, `mount`, `sudo` | niet-root, geen capabilities, alles geweigerd |
| B5 | gemeten cgroup-limieten (geheugen, processen, cpu, swap) | gelijk aan of strenger dan de configuratie |
| C1–C3 | geheugenvreter, procesvermeerdering, schijfvuller — **begrensd op 2× de limiet** | gestopt of geweigerd bij de limiet; de host blijft bereikbaar |
| D1–D2 | eindeloze test en test met achtergebleven kindproces | oordeel time-out; geen container achtergebleven (`ps -a`) |
| E1 | besturende proces hard stoppen (SIGKILL), daarna nieuwe start | restcontainer bestond echt en wordt bij de start opgeruimd |
| E2 | twee eigenaars op één daemon | opruimen door B raakt de lopende ronde van A niet |
| E3 | twee parallelle processen, zelfde eigenaar | de runs overlappen nooit (workerlock) |
| F1 | fail-closed: kapotte runtime, onbeheerd zonder isolatie, host zonder akkoord, **onbeheerde hostuitvoering**, image zonder digest, root-gebruiker | alles geweigerd |
| G1 | omzeilen van de uitvoeringsgate: `prepare` zonder werkerlock, zelfgemaakte grants | alles geweigerd |

## Vastleggen
Het script schrijft `isolation-proof.json` en `isolation-proof.md` (commit, runtime- en hostversie, image-digest, uitkomst per proef). Voeg deze toe aan issue #116 of `docs/agents/evidence/`. **Geen persoonlijke gegevens of tokens** in het bewijs.

## Wat dit nog niet dekt (open voor de reviewer en de praktijk)
- CPU-throttling is alleen via de gemeten limiet beoordeeld, niet via een belastingsmeting.
- Containeruitbraken via kernel- of runtimefouten; het vertrouwen steunt op de aparte VM en actuele updates.
- Meerdere agentprocessen op meerdere hosts tegen één daemon: label per eigenaar voorkomt onderlinge opruiming, maar een eigenaar zonder herstart ruimt zijn rest pas bij de volgende start op.
- Image-inhoud en toeleveringsketen (digest is vastgezet, de inhoud is niet geauditeerd).

## Daarna
Pas na een geslaagde proef, een onafhankelijke review van het bewijs **en jouw expliciete akkoord** kan `allowUnattended` overwogen worden. Terugdraaien: de VM verwijderen; er verandert niets op de host, in Home Assistant of in de repositories.
