# Linux-updateketen (vervangt de Windows-update-agent) — v2, 17-12-2026

Ontwerpkeuze (review §8E): **herontwerp, niet porten.** De Windows-agent (±2.500 regels TS: `schtasks`, SID-ACL's, junctions) is op Debian niet bruikbaar. Resultaat: "geteste update aangeboden → Eelco keurt goed (GitHub-release) → geen handmatige serverhandelingen", met herstel bij elke fout.

## Keten in twee stappen
**Stap 1 — goedkeuring verifiëren en release bouwen: `scripts/51-github-release.cjs`** (Node, geen afhankelijkheden, alleen-lezen GitHub-token in een 0600-bestand). Een naam in een JSON-bestand is *niet* genoeg; er wordt gecontroleerd:
1. GitHub-release bestaat, geen concept, geen pre-release, **gepubliceerd door een numeriek GitHub-id uit `--approver-ids`** (id's zijn onveranderlijk; inlognamen niet). Het publiceren van de release door Eelco = zijn goedkeuring ("tik op de iPhone").
2. De tag (ook geannoteerd) wijst naar commit C; C staat in de lokale clone; lokaal verplaatste tag ≠ API = NO-GO.
3. C kwam via een **gemergde pull request in de standaardbranch, gemerged door een goedgekeurd id**, en is bereikbaar vanuit die branch (API-`compare` + lokaal `merge-base`).
4. Geen herhaling of downgrade t.o.v. `--current-commit` (onbekende huidige commit = NO-GO).
5. De software wordt **lokaal uit C gebouwd** (`git archive`, niet de bronarchieven van GitHub) en `release.json` wordt door het script zelf geschreven, met `approvedById`, PR-nummer, `evidenceSha256` (hash van alle API-antwoorden, ook in `evidence.json`).
**Stap 2 — installeren: `scripts/50-apphost-update.sh`.** Met `APPHOST_APPROVER_IDS` gezet eist het `source=github-release`, een `approvedById` uit die lijst, een bewijs-hash en een door root beheerde, niet-schrijfbare release-map; daarbovenop de bestaande controles (SHA-256, commit-id in het tarball, onveilige paden, `schemaChange` expliciet, `--approved-by` ∈ `APPHOST_APPROVERS`, huidige versie gezond, schijfruimte, `flock`).

## Installatie en herstel (v2: wat er veranderd is t.o.v. v1)
1. **Service eerst stoppen, dan pas koude back-up** — als de **echte serviceaccount** (`runuser`/`setpriv`), naar `pre-update/` met SHA-256 (+ `.secret`-kopij en hash). Zo kan er geen schrijfactie meer verloren gaan tussen back-up en stop (v1: venster van seconden).
2. Statusbestand `update.state` (stage = stopping → stopped → backed_up → switched → started → done/done_rolled_back/ROLLBACK_FAILED).
3. **Elke fout, elk exit-pad en de signalen INT/TERM/HUP** na het stoppen leiden tot gecontroleerd herstel (traps; herstel zelf is niet onderbreekbaar): stop → aanwijzer terug en geverifieerd → database terug met `0600` en eigenaar `<service>:<groep>`, SHA-256- en eigenaar/modus-controle, `-wal/-shm` weg → sleutelhash-controle → start → health. Direct falende start (bijv. systemd `start` geeft foutcode) wordt als elke andere fout behandeld.
4. **Mislukt het herstel zelf:** status `ROLLBACK_FAILED`, exit 3, JSON-log `rollback_failed`; nieuwe updates worden geweigerd tot `--recover --uitvoeren` slaagt (ook na een gecrasht updatescript/SIGKILL: status blijft `started`/… en `--recover` herstelt vanuit het statusbestand).
5. Lock-fd wordt niet doorgegeven aan services of hulpprocessen (gevonden en opgelost via de repetitie; een weesproces hield eerder de lock vast).
6. Release-map krijgt modus 0755 (de service moet de code kunnen lezen; gevonden via de repetitie).
Standaard **dry-run**; uitvoeren alleen met `--uitvoeren`.

## Bewijs: lokale repetities met **echte serviceaccounts** (`planner`/`homehub`, `setpriv`), gesimuleerde gegevens
Logs: `UPDATE-REPETITIE-LOG-2026-12-17-v2.txt`. `rehearsal/update-rehearsal.sh familyplanner|homehub <checkout> <oud> <nieuw>`.
- **Familie planner** (eaae5a2 → 0081fdb): 37 PASS / 0 FAIL. **HomeHub** (46cf3d2 → 1273844, **schema 5 → 6**, echte migratie, rollback herstelt schema 5): 35 PASS / 0 FAIL.
- Gedekt: dry-run wijzigt niets · geslaagde update met identieke gegevens, eigenaar/modus `0600` van de serviceaccount behouden, koude back-up 0600 · NO-GO: SHA-256, goedkeurder, ontbrekend GitHub-bewijs/onbekend id · **directe startfout** · crashende release · **database-beschadigende release** (mislukte migratie) · **SIGTERM tijdens de health-wacht** · **SIGKILL van het updatescript → statusbestand → nieuwe update geweigerd → `--recover`** · **mislukte rollback → exit 3, ROLLBACK_FAILED, weigering, later `--recover` slaagt** · gelijktijdige update (lock) · de andere serviceaccount kan de database niet lezen · **Familie planner: alle door de gebruiker bevestigde schrijfacties rondom de update blijven bewaard**.
- `scripts/51-github-release.cjs`: `rehearsal/github-release.test.cjs` — 16 PASS met API-fixtures, plus één echte alleen-lezen proef met `--use-gh`.

## Wat niet getest is / open
- **Echte GitHub-API:** met `--use-gh` is één keer alleen-lezen getest tegen een bestaande echte release (bbq_planner_card v5.18.0, door de Actions-bot gepubliceerd; er is niets aangemaakt): de volledige keten slaagde. Daarbij bleek dat `/commits/{sha}/pulls` **geen `merged_by`** geeft; 51 haalt nu elke PR apart op (fixtures aangepast, 16 PASS). Nog ongetest: eigen token-HTTPS-pad (`--token-file`), rate limits, privé-repo's, een release van Eelco zelf. Een gecompromitteerd GitHub-account met merge-/release-rechten of een geforceerde tag-verplaatsing wordt niet door dit script voorkomen; mitigatie: branch-/tag-regels (privé-repo's: betaald plan nodig) en optioneel ondertekende tags (DEFER, apart besluit Eelco).
- Echte systemd-units (de repetitie gebruikt een `svc.sh`-vervanger met `setpriv`, de units zelf zijn statisch gecontroleerd en met `systemd-analyze security` beoordeeld), Caddy, Tailscale, echte VM 103.
- Eenmaal gestopte service = korte downtime tijdens de back-up (seconden tot een halve minuut): bewust gekozen boven dataverlies.
