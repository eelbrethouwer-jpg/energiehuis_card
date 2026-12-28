# Infrastructuurbewaking — architectuurvoorstel

## Keuze in het kort

Home Assistant haalt met de integratie **Proxmox VE Custom** alle metingen op en bewaart de historie. Het dashboard gebruikt alleen ingebouwde HA-kaarten. De **Infrastructure Agent** doet alleen wat daarna nog ontbreekt: beoordelen, voorspellen, terugkerende storingen onthouden en voorstellen voorbereiden.

```
Proxmox (pve) ──alleen lezen, eigen token──► HA-integratie proxmoxve_custom ──► sensoren + langetermijnstatistieken
                                                                                  │                │
                                                                  HA-dashboard ◄──┘                ▼ GET /api/states + 1 leesopdracht
                                                                       ▲              Infrastructure Agent (HA-app)
                                                                       └── /share/infrastructure_agent/status.json ◄──┘

Cockpit Collector (VM 103) ──eigen token──► Proxmox: aan/uit per VM ──► cockpit        (blijft ongewijzigd)
```

## Wat bestaat al, wat ontbrak

| Onderdeel | Aanwezig in de integratie of HA | Gebouwd |
|---|---|---|
| Processor, geheugen, schijf, netwerkteller, status, opstartmoment per server en VM | ja | – |
| Opslag, schijftemperatuur en slijtage (SMART), wachten op schijf, swap | ja | – |
| Laatste back-up, resultaat, loopt nu, mislukte taken in 24 uur | ja | – |
| Historie en grafieken | ja, recorder en statistiekkaart | – |
| Netwerksnelheid | teller aanwezig | 12 ingebouwde `derivative`-sensoren (instelling, geen code) |
| Overzicht per VM met detailpagina | kaarten aanwezig | dashboardindeling |
| Oordeel, voorspelling, terugkerende storing, capaciteitsvraag, verdeling tussen VM's, stroom | nee | Infrastructure Agent |
| Verklaring van processor- en moederbordtemperatuur | alleen met PVE-mods op de Proxmox-server | niet; vraagt wijziging aan Proxmox zelf |

De integratie die HA zelf meelevert (`proxmoxve`) kan ernaast blijven staan. Voor dit doel is de Custom-versie nodig: vaste, taalonafhankelijke entiteit-ID's, details van mislukte taken en SMART-gegevens.

## Vergelijking met de Cockpit Collector

| | Cockpit Collector | Proxmox-integratie + agent |
|---|---|---|
| Doel | aantonen of een VM aan of uit staat, plus GitHub-, agent- en bewijsstatus | capaciteit, trends, back-ups, advies |
| Leest | één adres: `cluster/resources?type=vm` | alle leesgegevens binnen PVEAuditor |
| Werkt als Home Assistant uit staat | ja | nee |
| Besluit | **behouden, ongewijzigd** | aanvullend |

Er is bewuste overlap op één punt: aan/uit per VM. Die houden we, omdat de Collector ook werkt als VM 100 uitvalt. Alles daarbuiten wordt één keer gemeten.

## Hergebruik binnen de agent

Ongewijzigd hergebruikt: `agent/beta/ha-ws-readonly.cjs` (alleen twee leesopdrachten), `agent/core/store|lock|scheduler`, `agent/energy/time`. De HA-leesclient is een klein uittreksel uit `agent/lib.cjs` (`ha-reader.cjs`, alleen GET), zodat wijzigingen aan de Energy Agent deze app niet raken; een test bewaakt gelijk gedrag. Nieuw staat in `agent/infrastructure/`:

| Bestand | Taak |
|---|---|
| `inventory.cjs` | sensoren → één overzicht, met kwaliteit `measured`, `stale` of `unknown` |
| `trends.cjs` | groei, avondvenster, afwijking van hetzelfde uur |
| `events.cjs` | geheugen voor herstarts, uitval en mislukte taken |
| `analysis.cjs` | feiten, voorspellingen, advies, capaciteit |
| `meters.cjs` | onthoudt wanneer een stroommeter aantoonbaar meldde |
| `energy.cjs` | gemeten en geschat verbruik, strikt gescheiden |
| `contract.cjs` | gesloten statusdocument `infra-status/1` |
| `agent.cjs`, `run.cjs`, `server.cjs`, `ui.cjs` | uitvoering en pagina |

`core/policy.cjs` is niet uitgebreid met een nieuwe agentnaam: dat zou ook de twee bestaande Energy-apps wijzigen. De agent heeft geen gereedschap dat iets kan veranderen, dus er valt niets toe te staan.

## Feiten, voorspellingen en advies

- **Feit:** waarde, bron, tijdstip en kwaliteit. Ouder dan 10 minuten telt niet mee. Onbekend is nooit nul.
- **Voorspelling:** alleen met genoeg historie (groei 14 dagen, avondvenster 7 avonden) en altijd met het aantal dagen erbij. Rekenmethode: mediaan en Theil-Sen, geen AI-model en geen externe dienst.
- **Advies:** reden, voorbereide stappen, effect, risico en terugweg. Uitvoeren is mensenwerk na akkoord.

Autonomieniveau 3 betekent hier: zelfstandig lezen, rekenen en voorbereiden. Er is geen uitvoeringspad in de code, geen Proxmox-token bij de agent en geen HA-servicecall.

## Capaciteit voor AI-opdrachten

Cloudbouw draait bij Anthropic en gebruikt deze server alleen om te starten. De echte vraag is dus of VM 103 draait. Een Codex-review draait wél hier (VM 101, hooguit 2 GB). Uitkomst: `yes`, `tight`, `no` of `unknown`. De uitkomst is advies en houdt niets tegen.

- Uitgangspunt is de krapste stand: nu, of een drukke avond uit de historie. De review telt daar **altijd met haar volle grens bij op**. Of eerdere reviews al in de historie zitten is niet te bewijzen, dus de uitkomst kan te streng zijn, maar niet te gunstig.
- `yes` vraagt alles tegelijk: na het werk blijft 10 % vrij, alle draaiende VM's samen passen ook op hun maximum, VM 101 heeft binnenin genoeg ruimte, en er zijn minstens 7 avonden gemeten.
- Mist een van die gegevens, dan is de uitkomst hooguit `tight`.
- Zolang VM 101 en VM 105 allebei draaien, is de uitgifte 108 % en is `yes` dus niet mogelijk.

## Stroom en Energiehuis

| | Bron | Label |
|---|---|---|
| Gemeten | slimme stekker met W- en/of kWh-sensor in HA | gemeten |
| Geschat | zelf ingevuld rust- en maximumvermogen × processorbelasting | geschat |
| Verband belasting–verbruik | minstens 72 gezamenlijke uren en R² ≥ 0,3; anders "niet beschikbaar" | berekend uit metingen |
| Aandeel AI-platform | rustverbruik naar toegewezen geheugen, extra verbruik naar processorgebruik | altijd geschat |
| Kosten per opdracht | alleen een bovengrens per uur review; cloudbouw geen verbruik van betekenis hier | bovengrens |

Voor "nu" telt alleen een verse waarde: vermogen hooguit 10 minuten oud, prijs en kWh-teller 2 uur. Voor dag en maand houdt de agent zelf bij wanneer de meter aantoonbaar meldde:

- Bij uitval (onbereikbaar, of langer dan 2 uur stil) tellen alleen hele uren tot de laatste melding.
- Ook na herstel blijven de uren van de uitval buiten de telling. Het verbruik kan daardoor te laag zijn, nooit verzonnen; onder 95 % gemeten uren staat dat erbij.
- Heeft de agent de meter nog nooit zien melden en is hij nu onbereikbaar, dan is er geen gemeten verbruik.
- Uren van vóór de agent, of terwijl de agent uit stond, komen uit de historie van Home Assistant. Een meter die toen stilviel zonder "onbereikbaar" te worden, is achteraf niet te herkennen.

Een bedrag verschijnt alleen als voor minstens 90 % van de uren een prijs bekend is. De stekker komt in het bestaande HA Energiedashboard onder **Individuele apparaten**. Een regel "Server" op de Energiehuis-kaart is een kleine vervolgstap; de kaart is nu niet gewijzigd. Een server hoort alleen achter een stekker die niet per ongeluk uit kan.

## Grenzen

- Valt VM 100 uit, dan valt ook deze agent weg. De Collector en de verouderingsmelding in de cockpit vangen dat op.
- De server is één machine: bij uitval van Proxmox is alles weg. Melden kan dan alleen de cockpit, door het uitblijven van gegevens.
- Proxmox telt bij sommige VM's tijdelijke bestanden mee als gebruikt geheugen. Daarom staat bij elk geheugenadvies eerst een controle binnen de VM.
- De back-upsensor toont de laatste taak. Welke VM's erin zaten, is alleen bekend als Proxmox dat bij de taak vermeldt.
