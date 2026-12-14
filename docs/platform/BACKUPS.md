# PLATFORM-06 — Back-ups en herstel

## Wat wordt bewaard
Platformdatabase (SQLite: register, goedkeuringen, audit-index, AI-gebruik, configuratieversies), agentgeheugen (JSON per agent incl. `.history.json` en `.audit.jsonl`), configuratie (zonder secrets), Compose-bestand en image-digests. **Niet** in de gewone back-up: secrets, tokens, certificaten, sessies.

## Consistente momentopname
1. Het platform schakelt kort naar **onderhoudsmodus** (agents voltooien lopende analyse, nemen geen nieuwe taken; Control Center toont "back-up bezig"). Duur: seconden.
2. SQLite: `VACUUM INTO '<bestand>'` of de online `.backup`-API (consistent bij WAL), daarna `PRAGMA integrity_check`.
3. JSON-bestanden: kopiëren **onder dezelfde bestandslock** als de agent (`withLock`), dus nooit midden in een schrijfactie; per bestand een SHA-256 in een manifest.
4. Alles in één archief met `manifest.json` (`agentId → versie, kernversie, epoch`, hashes, tijdstip, `instanceId`). Daarna hervat het platform. Een VM-snapshot (VMware) vóór wijzigingen vult dit aan maar **vervangt het niet** (snapshots zijn niet applicatie-consistent en zijn de bron van het oude-snapshotrisico, zie FENCING.md).

## Versleuteling en geheimen
Archief wordt versleuteld met **age** (X25519, bestaand beproefd gereedschap; geen eigen cryptografie). De privésleutel staat **niet** op de ASUS-server (op papier/wachtwoordmanager van de eigenaar + tweede kopie offline). Geheimen (tokens, mTLS-sleutels) staan in een apart, versleuteld secrets-archief dat alleen op expliciet verzoek wordt gemaakt; gewone exports (JSON via API/Control Center) bevatten nooit secrets (scan-test). Persoonsgegevens (Family) staan versleuteld in dezelfde back-up en worden nooit onversleuteld geëxporteerd.

## Locatie en retentie
Back-up **buiten de ASUS-schijf**: tweede fysieke schijf/NAS en een versleutelde offsite-kopie (keuze eigenaar, B8). Retentie 7 dagelijks, 4 wekelijks, 6 maandelijks; automatische verwijdering alleen na een geslaagde verificatie van de nieuwere set. De back-uptaak is een platform-agent (alleen lokale schrijfrechten) met health- en alarmstatus; een back-up ouder dan 36 uur geeft een waarschuwing.

## Gecontroleerd herstel (nooit stil)
1. Herstel kan alleen door de eigenaar met herbevestiging (passkey) en op een **gestopte** runtime.
2. Controle: archief-hash, manifest, `integrity_check`, schema- en kernversie compatibel (onbekend toekomstig schema → weigeren).
3. **Dubbele-uitvoeringsbeveiliging:** na herstel start het platform **altijd in quarantaine** (FENCING.md §5): de hersteld `epoch` wordt met 1 verhoogd, de `fence` vernieuwd en `instanceId` bijgewerkt; agents starten pas na bevestiging van de eigenaar, en pas nadat het Control Center heeft getoond welke agents extern eigendom zijn (bijv. de Energy HA-app) en dat die niet actief zijn.
4. Het herstel bewaart het bestaande (beschadigde of oudere) datapad als `.pre-restore-<tijd>`; niets wordt overschreven.

## Test op een schone omgeving
Maandelijks (en vóór elke platformupdate): herstel de nieuwste back-up op een **lege wegwerp-VM** (zonder agents-connectors en zonder secrets): `restore --verify` start de runtime in testmodus (alleen lezen, fictieve connectors), voert de integriteits- en schematests uit en rapporteert OK/FOUT. Slaagt dit niet, dan geldt de back-up als niet bruikbaar. Het resultaat staat in het Control Center ("laatste geslaagde herstelproef").

## RC2 (PLATFORM-13)
Onderhoudsmodus is verplicht; alle bestandslocks worden tegelijk gepakt (globale consistentie); expliciete allowlist van agentmappen en de extensies `.json`/`.jsonl` (ruwe SQLite-bestanden apart via checkpoint + `VACUUM INTO`); symlinks worden geweigerd; aantallen en groottes zijn begrensd; het archief wordt **vóór uitpakken** gecontroleerd (alleen gewone bestanden en mappen, geen absolute of `..`-paden); manifestpaden volgen een vast patroon; extra bestanden buiten het manifest worden gemeld; versleuteling met `age` is getest met een echte `age`-binary (zonder sleutel onleesbaar). Dit is **geen productiebackup**: er is geen planning, geen offsite-kopie en geen geteste herstelproef op een schone VM.

## RC3 (PLATFORM-13/11)
Onderhoudsprotocol via `supervisor.quiesce()` (agents bewezen gestopt, release hervat ze, ook bij een fout); SQLite telt mee in alle limieten; unieke manifestpaden; archief- en ontsleutelgrens; atomische promotie (`.part` → doel); herstel via staging met herstelmarkering vóór extractie. Echte `age`-tests zijn alleen ontwikkelaarsbewijs; er is geen productiebackup.
