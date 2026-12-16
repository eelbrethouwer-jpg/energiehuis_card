# Linux-updateketen (vervangt de Windows-update-agent) — 17-12-2026

Ontwerpkeuze (review §8E): **herontwerp, niet porten.** De Windows-agent (±2.500 regels TS: `schtasks`, SID-ACL's, junctions, ondertekende manifesten) is op Debian niet bruikbaar. Het gewenste resultaat — "geteste update aangeboden → Eelco keurt goed → geen handmatige serverhandelingen" — is met ±120 regels bash te leveren op basis van wat al bestaat: de release-map + aanwijzer uit `42-apps-deploy.sh`, de app-eigen back-up (`--backup`) en systemd.

## Keten (`scripts/50-apphost-update.sh`)
1. **Release-identiteit:** `release.json` (`app`, `version`, `tag`, `commit` 40-hex, `tarball`, `tarballSha256`, `schemaChange` true/false, `approvedBy`) + tarball (`git archive`).
2. **Verificatie:** manifest-velden strikt; SHA-256 van het tarball; **commit-id in het tarball** (`git get-tar-commit-id`) moet gelijk zijn aan het manifest; onveilige paden geweigerd; geen aanname over `schemaChange`.
3. **Expliciet akkoord:** `--approved-by` moet in `APPHOST_APPROVERS` staan én gelijk zijn aan `approvedBy` in het manifest.
4. **Voorcontrole:** huidige versie gezond, schijfruimte, geen gelijktijdige update (`flock`), release nog niet aanwezig.
5. **Back-up vooraf:** app-eigen consistente back-up (+ `.secret`) naar `pre-update/`; leeg of mislukt = NO-GO.
6. **Installatie:** uitpakken naar `releases/<commit>`, service stop → aanwijzer atomair → start.
7. **Healthcheck:** wacht `HEALTH_WAIT_S` s op HTTP 200.
8. **Rollback bij falen:** stop → aanwijzer terug → **database altijd terug uit de back-up van vlak vóór de update** (migraties zijn alleen-vooruit; oude code werkt niet op een nieuwer of beschadigd schema; schrijfacties in dat korte venster gaan verloren en worden gelogd) → start → healthcheck → exit 1.
9. **Databasemigraties:** door de app zelf bij de start (Familie planner migreert oudere schema's; Core migreert vooruit). `schemaChange=true` is een verplicht, expliciet veld voor het audit-spoor; rollback herstelt de database in beide gevallen.
10. **Logging:** JSON-regels in `update.log` (backup, staged, switched, success/health_failed, rollback_ok/db_restored/…) + `last-update.json`; opruimen: maximaal 3 eigen releases (alleen 40-hex-mappen; nooit `current` of de vorige).
Standaard **dry-run**; uitvoeren alleen met `--uitvoeren`.

## Bewijs (lokale repetitie, echte Familie-planner-versies 0.5.4 → 0.5.5, gesimuleerde gegevens): `rehearsal/update-rehearsal.sh`
23 PASS / 0 FAIL: dry-run wijzigt niets · geslaagde update met identieke gegevens, back-up, log · NO-GO bij verkeerde SHA-256, niet-bevoegde goedkeurder, afwijkende goedkeurder in manifest, afwijkend commit-id, ontbrekende `schemaChange` · installatie ongewijzigd na weigeringen · **kapotte release → rollback** (aanwijzer, app gezond, gegevens identiek) · **release die de database beschadigt → database teruggezet** · gelijktijdige update geweigerd. De repetitie vond **een echte fout** (de lock-descriptor lekte naar de gestarte service en hield de lock vast); hersteld.

## Wat niet getest is / open
- **Goedkeuring via GitHub (de eigenlijke "tik op de iPhone")** is **nog niet gebouwd**: de lokale modus verwacht een gevulde `--release-dir`. Voorstel (P0-4 vervolg): Eelco publiceert een GitHub Release; een kleine fetch-stap (read-only token in een 0600-bestand op VM 103, voor privé-repo's) controleert via de API dat de release gepubliceerd is (niet concept/pre-release) door een goedkeurder uit `APPHOST_APPROVERS`, haalt de tag op en bouwt lokaal met `git archive` + `release.json`. **Let op:** de door GitHub gegenereerde "Source code"-archieven hebben geen gegarandeerd stabiele checksum; daarom lokaal bouwen vanuit de getagde commit. Zonder Actions.
- Echte systemd-services, Caddy, Tailscale; HomeHub-pad (script ondersteunt `--app homehub`, de repetitie dekt alleen Familie planner); echte VM; ondertekende tags (DEFER).
- Rollback verliest schrijfacties in het venster tussen back-up en falen (seconden, service staat stil): bewust en gelogd.
