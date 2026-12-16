# Installatievoorbereiding Agent Platform (checklist; NIETS hiervan is uitgevoerd)

**Doel:** zodra de architectuur, de hardware en de reviewgates zijn goedgekeurd, zo snel mogelijk veilig installeren. Geen VM geïnstalleerd, geen fysieke serverwijziging, geen migratie, geen productieactivatie.

## 0. Voorwaarden (stop bij één "nee")
| # | Voorwaarde | Bewijs |
|---|---|---|
| 1 | Hardwarerapport van `Inventarisatie-ASUS.ps1` is gedeeld en voldoet (minimaal 8 GB RAM en 4 vCPU vrij voor Platform + TestLab, SSD, 140 GB vrij; virtualisatie aan) | rapport |
| 2 | Onafhankelijke review van de platformarchitectuur: GO | issue #116 |
| 3 | TestLab-isolatieproef op echte infrastructuur: GO (QUALITY-01) | `isolation-proof.md` |
| 4 | Back-uplocatie buiten de ASUS-schijf gekozen (B8) en `age`-sleutel veiliggesteld | eigenaar |
| 5 | Besluiten B1–B13 genomen (`BESLUITEN.md`) | eigenaar |
| 6 | Externe getuige (apart volume/NAS, niet in de VM-snapshot) gekozen voor eigenaarschap | eigenaar |

## 1. Volgorde (na akkoord)
1. **Snapshot en back-up** van de Home Assistant-VM (alleen als vangnet; HA wordt niet gewijzigd).
2. **Platform-VM** (Ubuntu Server LTS minimal, 4 vCPU/8 GB/100 GB aanbevolen): vast IP, `unattended-upgrades`, `deploy/install.sh` eerst als **plan** (`sudo ./install.sh`), daarna `--uitvoeren`.
3. **Tailscale** op alleen de Platform-VM; ACL: alleen eigenaarsapparaten naar poort 8480. Geen poort naar internet.
4. **Secrets** aanmaken in `/srv/agent-platform/secrets` (0400, per agent; HA-token alleen voor `ha-read-proxy`).
5. **Compose** met images op digest; eerst alleen `runtime` (Control Center, fictieve agents), daarna de agents één voor één. Elke live-agent start pas na commitgebonden vrijgave in de GateStore.
6. **TestLab-VM** apart (geen route naar HA/Platform behalve het taakkanaal); isolatieproef draaien (`scripts/testlab/run.sh`).
7. **Back-up en herstelproef** op een lege wegwerp-VM voordat de eerste echte agent wordt overgedragen.
8. Per agent: schaduwrun → overdracht volgens `FENCING.md` (nooit parallel).

## 2. Terugval
VM uitzetten of snapshot terugzetten **en** daarna altijd `confirmAuthoritative` door de eigenaar (herstel = quarantaine). Home Assistant-VM, de Energy-app en de agents op hun huidige plek blijven ongewijzigd tot een agent expliciet is overgedragen.

## 3. Wat nog gebouwd moet worden vóór echte installatie
Passkey-authenticatie (PLATFORM-04), mTLS-workerkanaal (PLATFORM-03), HA-leesproxy WebSocket-transport en container-image (PLATFORM-12), AI Gateway-code (PLATFORM-08), gedeeld kernpakket (PLATFORM-05), geplande back-uptaak (PLATFORM-06), stabiele SQLite-binding (B-besluit).
