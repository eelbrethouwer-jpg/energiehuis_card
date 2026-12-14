# Migratieplan, roadmap, acceptatie en installatie/terugval

## Kritiek op de voorgestelde volgorde
Voorstel eigenaar: Basis → Product → Energy → Pitmaster → Quality-regie → Innovation → overige.
Beoordeling: de volgorde is goed met drie aanpassingen.
1. **Fase 0 vóór de basis:** de herstelwerkzaamheden en reviewgates van de eerste vier agents; plus de **TestLab-isolatieproef** (QUALITY-01). Het platform activeert geen Worker zonder die proef.
2. **Pitmaster vóór Energy** als kerst telt (14 dec nu): Pitmaster is klein, heeft weinig opslag en een eigen HA-koppeling, en is de reële praktijktest van de Connector-laag. Energy is groter en vraagt een 7-daagse proef. Alleen als Pitmaster tot na kerst wacht, blijft de oorspronkelijke volgorde gelden. *(Besluit voor de eigenaar.)*
3. **Quality-regie pas na bewezen isolatie**, niet gekoppeld aan een vaste plek in de rij: Quality op het platform = regie op de Platform-VM + uitvoering op TestLab.
Overige agents (Innovation, Family, …) pas ná de eerste vier én de platformacceptatie; geen nieuwe runtime-implementaties daarvoor.

## Single-writer: dezelfde agent nooit in twee omgevingen
1. Per agent bestaat een **eigenaar-markering** `owner.json` in de opslag (`environment`, `since`, `epoch`), geschreven onder de lock.
2. Een runtime start een agent alleen als hij eigenaar is; bij twijfel (markering onleesbaar, andere eigenaar) start hij **niet** (fail-closed).
3. Overdracht is een handmatige stap: (a) oude omgeving stoppen en bevestigen dat de heartbeat stil is, (b) back-up, (c) data kopiëren, (d) epoch verhogen, (e) nieuwe omgeving starten. De oude omgeving krijgt een `disabled`-markering zodat hij niet per ongeluk herstart.
4. Het Control Center toont per agent de eigenaar en waarschuwt als twee heartbeats met verschillende omgeving bestaan.
5. Tijdens de overgang draait de oude omgeving niet parallel "voor de zekerheid"; terugval is een nieuwe overdracht in omgekeerde richting.

## Migratie per agent
| Agent | Voorwaarde | Stappen | Terugval |
|---|---|---|---|
| Product | gates passed, platformbasis | config + `output/` kopiëren; schaduwrun (rapport schrijven naar aparte map, vergelijken met bestaand); dan eigenaar overdragen | oude omgeving hervatten (single-writer) |
| Pitmaster | review PR #75 + akkoord | token van de HA-gebruiker als secret; eerst naast de app draaien in alleen-lezen schaduw; status vergelijken met de oude run | stoppen; app blijft ongewijzigd |
| Energy | 7-daagse proef geslaagd, vrijgave | **HA-app blijft eigenaar** tot de platformversie gedurende 7 dagen identiek is in schaduw (geen eigen analyse-uitvoer die adviezen publiceert); dan overdracht; historie en `.history.json` migreren met behoud van originelen | HA-app opnieuw starten (vorige data blijft) |
| Quality | isolatieproef geslaagd + akkoord | regie op platform, uitvoering op TestLab; eerst alleen handmatig | uitvoering uit; geen host-uitvoering |
| Innovation, overige | eigen gates | volgens eigen ontwerp | n.v.t. |
Geen bestaande agent wordt in deze opdracht gemigreerd.

## Gefaseerde roadmap
| Fase | Inhoud | Uitgang |
|---|---|---|
| 0 | herstel eerste vier agents, TestLab-isolatieproef, hardwarecontrole (script), architectuurreview | GO van reviewer + akkoord eigenaar |
| 1 | repo `agent-platform`, `core/` verhuisd, runtime (supervisor, configuratie, back-up), Platform-API-skelet, installatie op een lege Platform-VM | acceptatie fase 1 |
| 2 | Control Center v0.1 (overzicht, status, pauzeren, goedkeuringen) | acceptatie op iPhone/tablet/desktop |
| 3 | Product op het platform (schaduw → eigenaar) | 2 weken stabiel |
| 4 | Pitmaster / Energy (volgorde zie boven) | per agent proef |
| 5 | Quality-regie + Worker | na isolatiebewijs |
| 6 | AI Gateway-basis (alleen deterministisch + registratie), daarna Innovation | geen betaalde API's |
| 7 | overige agents, HomeHub-integratie (apart akkoord) | — |

## Acceptatiecriteria (platform)
1. Elke agent start, stopt en herstart automatisch; na stroom-/VM-herstart draaien alle agents binnen 5 minuten zonder handwerk.
2. Crashlus wordt na N pogingen gestopt en zichtbaar gemeld; geen oneindige herstart.
3. Geen enkele agent draait in twee omgevingen (single-writer-test, inclusief afgebroken overdracht).
4. Back-up en herstel op een lege VM gelukt binnen het afgesproken tijdsbestek; back-up buiten de ASUS-schijf.
5. Control Center bruikbaar op 390 px zonder horizontaal scrollen, in het Nederlands; alle schrijfacties staan in het auditlog.
6. Alle bevoegdheden zijn afgedwongen: geblokkeerde effecten falen met audit; geen betaalde API's actief; AI-gebruik 0 tot akkoord.
7. Secrets komen nergens in logs, audit, config, back-up-exports of de API voor (scan-test).
8. Alle eerder afgeronde reviewbevindingen blijven gedekt: bestaande testsuites slagen ongewijzigd op de verhuisde code.
9. TestLab: negatieve isolatietests slagen op de echte VM (QUALITY-01) vóór enige Worker.
10. Onafhankelijke review van de architectuur en van elke fase; ontbrekende review = geen GO.

## Installatie- en terugvalplan (na goedkeuring; nu niets uitvoeren)
1. Hardwarecontrole met `scripts/platform/Inventarisatie-ASUS.ps1`; vergelijk met de minimale/aanbevolen eisen.
2. VM-snapshot/back-up van HA-VM en vrije schijfruimte bevestigen.
3. Platform-VM: Ubuntu Server LTS minimal, vaste IP, unattended-upgrades, UFW (alles dicht behalve Tailscale), Docker, Tailscale (ACL alleen eigenaarsapparaten).
4. TestLab-VM: aparte netwerk-/VLAN- of host-only segment zonder route naar HA/Platform behalve het taakkanaal; rootless Podman/Docker.
5. `deploy/compose.yml` met images op digest; secrets aanmaken; start; acceptatie fase 1.
**Terugval:** VM uitzetten of snapshot terugzetten; HA-VM, Energy-app en agents op hun huidige plek blijven ongewijzigd tot een agent expliciet is overgedragen. Niets in HA, HomeHub of de repositories verandert door de installatie.
