# Hostingvergelijking

Alle cijfers zijn **schattingen** (geen meting op de ASUS-server; zie het inventarisatiescript). Scores: ++ goed, + redelijk, − matig, −− slecht.

| Criterium | A. Ubuntu Server in VMware | B. Windows in VMware | C. Rechtstreeks op Windows-host | D. Linux + Docker Compose (in A) |
|---|---|---|---|---|
| RAM/CPU | ++ ~1–2 GB RAM idle, 2 vCPU volstaat | − ~4 GB+ voor Windows alleen | + geen VM-overhead, maar deelt met de host | ++ Compose-overhead verwaarloosbaar |
| Stabiliteit | ++ LTS, weinig herstarts | − updates/herstarts | − host-updates raken productie | ++ `restart: unless-stopped`, healthchecks |
| Beveiliging | ++ minimale installatie, aparte VM, AppArmor | + groter aanvalsoppervlak | −− agents op de productiehost; geen isolatie | ++ containers per agent, read-only, minimale rechten |
| Onderhoud | + `apt` + unattended-upgrades | − Windows-beheer | + bekend, maar vermengd met host | + één Compose-bestand, versies vastgezet |
| Uitbreidbaarheid | ++ nieuwe agent = nieuwe service | + | − | ++ |
| Kosten | ++ gratis (Ubuntu) | −− Windows-licentie | ++ geen extra | ++ |
| Back-ups | ++ VM-snapshot + bestandsback-up van één datamap | + | − eigen schema nodig | ++ volumes + snapshot |
| Installatiegemak | + Linux-kennis nodig; script/handleiding levert die | ++ vertrouwd | ++ snelst | + |

**Conclusie:** **A + D** (Ubuntu Server LTS in VMware met Docker Compose). Reden: isolatie van de host en van Home Assistant, laagste verbruik, gratis, eenvoudige back-up. C wordt afgeraden (agents naast productie, geen isolatie, host-updates). B alleen als Linux écht niet haalbaar is.

## Hardware (schatting; controleren met het script)
| | Minimaal | Aanbevolen |
|---|---|---|
| Platform-VM | 2 vCPU, 4 GB RAM, 40 GB SSD | 4 vCPU, 8 GB RAM, 100 GB SSD |
| TestLab-VM | 2 vCPU, 4 GB RAM, 40 GB | 4 vCPU, 8 GB RAM, 100 GB (wegwerpcontainers + images) |
| Lokale AI (optioneel, later) | niet aanbevolen zonder GPU | eigen besluit na meting; kleine modellen vragen ≥ 16 GB extra RAM |
| Totaal naast HA-VM | 8 GB RAM, 4 vCPU vrij | 16 GB RAM, 8 vCPU vrij |
Voorwaarde: SSD (geen HDD) voor VM's, vrij geheugen op de host zonder swap-druk, UPS of nette afsluiting, VM-back-ups buiten de ASUS-schijf.
