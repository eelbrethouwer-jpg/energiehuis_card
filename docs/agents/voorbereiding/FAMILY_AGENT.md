# Family Agent — architectuur en acceptatie (voorbereiding, doelniveau 3)

**Status: ontwerp. Niets gebouwd, niets geactiveerd.** Doelniveau 3 = zelfstandig analyseren en acties **voorbereiden ter goedkeuring**; de agent wijzigt nooit zelf agenda, taken, voorraad of berichten. De Familie Planner (zelfgehoste webapp, eigen database) is in deze sessie niet geïnspecteerd; de koppeling hieronder is een contractvoorstel en moet bij bouw tegen de echte app worden gecontroleerd. De BBQ Planner heeft al een uitwisseling met de Familie Planner (voorraad, `#/naar-bbq`, v5.16–v5.18).

## Doel
Conflicten en vergeten voorbereidingen **vroeg signaleren** voor: gezinsplanning, afspraken, boodschappen, voorraad, taken, verjaardagen en planningsconflicten.

## Privacyregels (hard)
- **Geen persoonsgegevens naar externe diensten zonder expliciete toestemming.** Geen externe AI, geen cloud-API, geen telemetrie.
- Gegevens van kinderen: geen export, niet in Git, niet in logs of auditlog; het auditlog bevat alleen type, tijdstip en een lokale referentie-ID, geen inhoud.
- Geheugen minimaal: geen inhoud van afspraken buiten de app; alleen afgeleide signalen met een vervaldatum.
- Statuspagina toont signalen, geen volledige agenda-inhoud buiten de ingelogde Ingress-sessie.

## Signalen (deterministisch, uit app-gegevens)
| Domein | Signaal | Voorbeeld |
|---|---|---|
| Afspraken | overlap, reistijd ontbreekt, dubbele afspraak, afspraak in de nacht door tijdzonefout | twee afspraken die samenvallen |
| Taken | vervallen, geen eigenaar, te veel op één persoon op één dag | |
| Boodschappen | ingrediënten voor een geplande maaltijd ontbreken (koppeling met BBQ-boodschappenlijst) | BBQ op zaterdag, rub ontbreekt in voorraad |
| Voorraad | onder minimum, houdbaarheid verloopt | |
| Verjaardagen | naderend, nog geen cadeau/plan, valt samen met andere activiteit | |
| Planning | maaltijd + afspraken + BBQ-serveertijd conflicteren | koken tijdens een afspraak |

Voorstellen zijn **herleidbaar** (welke gegevens leidden tot het signaal) en met één tik af te wijzen; afwijzen wordt onthouden zodat hetzelfde voorstel niet terugkomt.

## Hergebruik van de gedeelde kern
Scheduler (ochtend, avond, bij agendawijziging), `store`/`lock` (domeinvalidatie), `audit` (zonder inhoud), `policy` (niveau 3: `read`, `local_write`, `propose`), `approvals`, `health`, statuscontract en testcomponenten. Alleen nieuw: de **app-API-lezer** (alleen GET) en de signaalregels.

## Bevoegdheden
| Zelfstandig | Na goedkeuring | Nooit |
|---|---|---|
| app-API lezen, signaleren, voorstel opstellen | agenda/taak/boodschap wijzigen of een bericht sturen — uitgevoerd door de eigenaar of een apart goedgekeurd pad, niet door de agent | gegevens exporteren, externe diensten gebruiken, kinderen identificeerbaar in logs |

## Acceptatiecriteria
1. Elk voorstel noemt de bron (afspraak/taak) en is met één tik af te wijzen; afgewezen voorstellen keren niet terug.
2. Geen enkel netwerkverzoek buiten de Familie Planner-API; geen persoonsgegevens in log, audit of Git (scan-test).
3. Tijdzones, zomertijd, herhalende afspraken en verjaardagen op 29 februari correct.
4. Uitval van de app geeft status "offline", nooit een gok.
5. Dagsignalering (0.1) draait read-only; voorstellen met goedkeuring (0.2) pas na review en akkoord.

## Teststrategie
Uitsluitend **fictieve demodata** (verzonnen gezin, verzonnen kinderen). Fixtures: overlappende afspraken over middernacht/zomertijd, herhaalregels, lege/kapotte velden, enorme lijsten, injectietekst in afspraaktitels. Privacy-test: zoek in alle uitvoer naar de fixture-namen buiten het toegestane statuskanaal.

## Open vragen voor de eigenaar
Welke gegevens mag de agent lezen (alleen titels/tijden, of ook notities)? Welk tijdstip voor ochtend-/avondsignalering? Wie krijgt de voorstellen te zien (alleen jij of ook de partner)?
