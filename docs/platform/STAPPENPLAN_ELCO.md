# Stappenplan voor Eelco: ASUS-hardware controleren en de Agent Platform-VM voorbereiden

**Je hoeft nu niets te installeren.** Stap 1 en 2 zijn alleen meten en kijken. Stap 3 en verder doen we pas na het reviewoordeel en jouw akkoord. Dit plan wijzigt de ASUS-server niet.

## Stap 1 — Hardware meten (10 minuten, alleen lezen)
1. Log in op de ASUS-server (Windows) als beheerder.
2. Zet het bestand `scripts/platform/Inventarisatie-ASUS.ps1` op de server (download het uit de repository `energiehuis_card`, branch `claude/platform-rc3`; of laat mij het als bestand sturen).
3. Klik rechts op **Start → Windows PowerShell (Beheerder)** en typ:
   `powershell -ExecutionPolicy Bypass -File .\Inventarisatie-ASUS.ps1`
4. Het script meet RAM, processor, schijven, VMware en vrije capaciteit en schrijft een rapport in **Documenten** (`asus-inventarisatie-….txt`). Het wijzigt niets en verstuurt niets.
5. Open het rapport en controleer dat er geen gegevens in staan die je niet wilt delen (computernaam en gebruikersnaam staan er bewust niet in; VM-namen wel). Stuur het rapport naar mij of plak het in het gesprek.

**Wat ik daarna beoordeel:** past er een Platform-VM (min. 2 vCPU, 4 GB RAM, 40 GB; aanbevolen 4 vCPU, 8 GB, 100 GB) en een TestLab-VM (zelfde maten) naast de Home Assistant-VM? Staan de VM's op een SSD? Staat virtualisatie aan?

## Stap 2 — Drie dingen kiezen (geen techniek nodig)
| Keuze | Waarom |
|---|---|
| Waar komen de back-ups? (andere schijf, NAS of versleutelde offsite) | Back-ups op dezelfde schijf als de VM's helpen niet bij een schijfdefect |
| Welk apart volume/NAS voor de **eigenaarschaps-getuige** (een klein bestand dat niet in de VM-snapshot zit)? | Zo merkt het platform een teruggezette snapshot |
| Waar draait de TestLab-VM (zelfde ASUS of een andere machine)? | Bepaalt hoe sterk de isolatie is |

## Stap 3 — Voorbereiden (pas na akkoord; nog steeds geen agents)
1. Maak in VMware een **snapshot van de Home Assistant-VM** (alleen als vangnet; Home Assistant zelf wijzigen we niet).
2. Download de **Ubuntu Server LTS ISO** (officiële site) en controleer de checksum.
3. Maak een **lege VM** "agent-platform" (2–4 vCPU, 4–8 GB RAM, 40–100 GB schijf, netwerk "bridged" of NAT; later beperken we het netwerk). Installeer Ubuntu Server minimal met een eigen gebruiker en SSH-sleutel.
4. Maak een tweede lege VM "testlab" (alleen als je de isolatieproef wilt doen) op een apart virtueel netwerk **zonder route naar Home Assistant**.
5. Zet op de Platform-VM alleen: automatische beveiligingsupdates en Tailscale. Verder niets; geen agents, geen tokens.

## Stap 4 — Controle voordat we iets starten
- [ ] Hardwarerapport voldoet · [ ] Back-uplocatie en getuige gekozen · [ ] TestLab-isolatieproef (apart, met `scripts/testlab/run.sh`) geslaagd en beoordeeld · [ ] Onafhankelijke review van de platformcode: GO · [ ] Jij zegt expliciet "ga door".

## Terugdraaien
Een lege VM verwijderen of de snapshot terugzetten. Home Assistant en je huidige Energy-app blijven al die tijd ongewijzigd.
