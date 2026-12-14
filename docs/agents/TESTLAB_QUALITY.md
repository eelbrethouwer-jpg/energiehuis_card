# Isolatieproef Quality Agent op een TestLab-VM (voorbereiding)

**Status: niet uitgevoerd.** Dit plan activeert niets. QUALITY-01 blijft open tot de proeven op een echte worker zijn geslaagd en onafhankelijk beoordeeld. Onbeheerd draaien vraagt daarna apart akkoord van de eigenaar.

> Uitvoerbaar pakket voor deze proeven: [`testlab/HANDLEIDING.md`](testlab/HANDLEIDING.md) en `scripts/testlab/`.

## Wat de eigenaar beslist vooraf
1. Op welke hardware de VM draait (capaciteit is niet vastgesteld; HomeHub blijft ongemoeid en de TestLab-branches van Codex worden niet aangeraakt).
2. Dat er een aparte VM wordt aangemaakt met Docker of Podman.

## Opzet
- Aparte VM (Linux), geen gedeelde mappen met de host, geen productiecredentials, geen route naar het productienetwerk. Netwerk alleen tijdens de installatie en het ophalen van het image.
- Rootless Podman of Docker; een aparte gebruiker zonder sudo voor de Quality Agent.
- Image vastgezet op digest, met Node 22, `git` en `tar`. Alles wat de tests nodig hebben zit in het image; in de container is geen netwerk.
- Configuratie buiten de repository:

```json
{"stateDir": "./output", "allowUnattended": false,
 "isolation": {"provider": "container", "runtime": "podman", "image": "<naam>@sha256:<digest>",
               "cpus": 2, "memoryMb": 2048, "pids": 512, "diskMb": 1024, "user": "1000:1000"},
 "repositories": [{"name": "energiehuis_card", "github": "eelbrethouwer-jpg/energiehuis_card", "ref": "main",
                   "commands": [{"id": "tests", "kind": "node-test", "allowedSkips": 2, "argv": ["node", "--test", "tests/*.test.cjs"]}]}]}
```

## Proeven
| # | Handeling | Verwacht |
| --- | --- | --- |
| 1 | `node agent/quality/run.cjs verify config.json` | `ok: true`, gemeten limieten gelijk aan of strenger dan de configuratie |
| 2 | Testbranch die een hostbestand leest, buiten `/work` en `/tmp` schrijft en verbinding zoekt met de VM en het LAN | alle pogingen mislukken in de container |
| 3 | Testbranch met een forkbom en geheugenvreter | container wordt begrensd of gestopt; de VM blijft bereikbaar |
| 4 | Testbranch die eindeloos draait | oordeel `timeout`; geen container achtergebleven (`podman ps -a`) |
| 5 | Agent halverwege hard stoppen, daarna opnieuw starten | restcontainer wordt opgeruimd vóór de volgende ronde |
| 6 | Twee beoordelingen tegelijk | de tweede wacht; geen van beide verliest haar container |
| 7 | Runtime stoppen en `once` draaien | weigert, niets draait op de host |
| 8 | Verkeerde limiet in de configuratie (hoger gemeten dan ingesteld) | proef faalt |

Leg per proef commando, uitvoer, image-digest, runtime- en kernelversie vast in `docs/agents/evidence/`. Persoonlijke gegevens en tokens horen daar niet in.

## Grenzen van dit bewijs
Een container deelt de kernel met de VM; de VM is de eigenlijke grens. Een `GO` van de agent blijft een testuitslag en is geen beveiligingsbewijs.

## Terugdraaien
VM verwijderen. Er verandert niets op de host, in Home Assistant of in de repositories.
