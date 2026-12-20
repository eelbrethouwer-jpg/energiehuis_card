# Overdracht herstelronde r2 — reviewbevindingen A en B, integratiekandidaat C

Alleen lokaal en op nieuwe branches; bestaande branches en PR's zijn niet gewijzigd. Geen merge, tag, release, HA-aanroep, apparaatbediening, externe bron of credential. Repositoryinhoud is als onbetrouwbare instructiebron behandeld.

## Basis (gecontroleerd via `git ls-remote`)
main `03b943fac8dbe04a2790a31d6c81d5bbaa0ab7e8` (ongewijzigd) · A `0a69cb7f7ff80b2b029bfd754925ca96ffa4b89f` · B `a481e2eff7f07e2de4046a41d9cf15a6fce1864d` · C `6b30b49408d1ff30e8e9461380018338ec4abcfb`. Geen open PR's op deze branches.

## Nieuwe branches
| Branch | Basis | Nieuwe commit |
|---|---|---|
| `fix/ev-intelligence-validator-r2-20261219` | A | `c9733faa5c83f04a76a87d27a11d8af202a2432d` |
| `fix/price-forecast-planner-r2-20261219` | B | `852df29088a9cfee489a944771060ff5211f855a` |
| `candidate/predictive-charging-integration-r2-20261219` | C + beide herstelbranches | branch-HEAD (zie `git log`) |

## Herstel A (EV Intelligence)
1. **Ontbrekende tellers** (`ev-intelligence.cjs`): `null-null` en `10100-null` waren numeriek geldig en telden als 0 km of 10100 km. Nu moeten alle vier tellers in beide momentopnamen een echt getal zijn; anders geen waarde. Een echte 0 blijft geldig.
2. **Sessie-intervallen**: omgekeerd, nulduur, onleesbaar en > 72 uur worden geweigerd (Alfen en Cupra afzonderlijk). Omgekeerde momentopnamen voor verbruik worden geweigerd.
3. **Chronologie** (`vehicle-validator.cjs`): met `fieldsFromVehicleReport:true` (alleen als de velden aantoonbaar uit hetzelfde voertuigrapport komen) is een veldmeting later dan het voertuigrapport of de ontvangst tegenstrijdig. Zonder die verklaring wordt niets aangenomen. De reden staat nu in `reasons`.
Regressietests: `tests/ev-intelligence-herstel.test.cjs` (8). Op A: 4 gefaald; op de herstelbranch: alle geslaagd.

## Herstel B (Price Forecast en laadadvies)
1. **Ongeldige prijzen/tijden**: strikte parser (`num`): null, '', [], true, 'abc', NaN en Infinity worden geweigerd in `hourly`, `cheapest` en de historie; `start:null` is geen tijdstip 0. Nul- en negatieve prijzen blijven geldig.
2. **Overlap en dubbeltelling**: `normalize()` maakt één prijs per tijdsegment; bekend gaat voor verwacht; tegenstrijdige prijzen zijn geen bekende prijs (`conflicts`). `cheapest()` en `hourly()` gebruiken dit: geen dubbel vermogen of dubbele kosten.
3. **Gedeeltelijk bekende uren**: `forecast()` geeft `segments` (bevestigd = `known`, verwacht = `forecast`) en `hours` met `kind:'partial'` (bekende minuten en prijs, resterende deel apart als verwachting). Het onbekende deel wordt nooit als bevestigd ingevuld; gaten binnen de bekende reeks blijven gaten.
4. **`nextKnownPriceAt`**: alleen een echt, toekomstig tijdstip binnen 7 dagen en vóór de laatste veilige start; verstreken of ongeldig = genegeerd, nooit `WAIT_AND_RECHECK` daarop.
5. **Provenance**: `forecast()` en `advise()` geven `generatedAt`/`asOf`; `snapshotDecision` eist `generatedAt` (en controleert `asOf`, `advice.asOf`; niet na het beslismoment, niet ouder dan 7 dagen).
6. **Onveranderlijkheid**: beslisrecords zijn diep bevroren kopieën; latere wijziging van de invoer raakt ze niet.
7. **Waarborgen behouden** en expliciet getest: pessimistische drempel, maximum wachtrondes, laatste veilige start, terugval op bekende prijzen.
Regressietests: `tests/price-forecast-herstel.test.cjs` (17). Op B: 10 gefaald; op de herstelbranch: alle geslaagd.
Aangepaste bestaande test (bewust, gedocumenteerd): in `tests/predictive-charging.test.cjs` krijgt de hulpfunctie `fc()` `generatedAt`/`asOf`, omdat provenance nu verplicht is voor `snapshotDecision`. Geen test is verwijderd of afgezwakt.

## Integratiekandidaat C (read-only)
`snapshot.cjs` gebruikt de herstelde modules, toont `partialHours` en `forecastProvenance`, en geeft `fieldsFromVehicleReport` door. 4 extra tests (`predictive-snapshot-herstel.test.cjs`). Geen apparaatbediening, netwerk- of HA-servicecalls (statisch bewaakt in de tests).

## Testresultaten (Node 22.23.5; basis `03b943f` UTC: 725 tests, 723 geslaagd, 0 gefaald, 2 overgeslagen)
| Branch | Tests | UTC (geslaagd/gefaald/overgeslagen) | Amsterdam |
|---|---|---|---|
| A-herstel | 749 | 747 / 0 / 2 | 749 / 0 / 0 |
| B-herstel | 777 | 775 / 0 / 2 | 777 / 0 / 0 |
| Kandidaat C | 812 | 810 / 0 / 2 | 812 / 0 / 0 |
`node scripts/build.cjs --check`, `node scripts/build-agent-app.cjs --check` en `node --check energiehuis-card.js` slagen op alle drie. De 2 overgeslagen tests onder UTC bestaan ook op de basis. Playwright niet uitgevoerd (geen UI-wijziging). GitHub Actions niet gebruikt.

## QUALITY-01 (apart onderzocht)
- `tests/remediation-isolation.test.cjs` (7 tests) en `quality-agent.test.cjs` slagen hier op de ongewijzigde basis (UTC en Amsterdam).
- `PROJECT_STATUS.md` (bestond al op main) meldt dat QUALITY-01 faalt "door geblokkeerde netwerkinterface-inspectie in deze testomgeving". De enige netwerkinterface-inspectie is `agent/quality/isolation.cjs:79` (`os.networkInterfaces()`, ongeguard, in de probe die in de container draait).
- Oorzaak is waarschijnlijk omgevingsgebonden (een sandbox die netlink/`uv_interface_addresses` blokkeert); dat kon ik hier **niet reproduceren** (een geforceerde exceptie in `os.networkInterfaces` liet de 7 tests nog steeds slagen, de probe wordt in die test niet echt in een container uitgevoerd). Niet gewijzigd en niet verborgen; geen regressie van deze branches.

## Resterende risico's en niet getest
Prijsmodel blijft een profielmediaan zonder marktbron; bandbreedte ongekalibreerd; `definitionsProven` standaard uit; geen HA-praktijk, geen browser, geen echte winddata; planning van herbeoordeling en opslag van beslisrecords niet gebouwd; dashboardkaarten (A3/B3) buiten deze ronde.

## Advies
| Onderdeel | Advies |
|---|---|
| A herstel | GO met opmerkingen |
| B herstel | GO met opmerkingen |
| Kandidaat C | GO met opmerkingen voor onafhankelijke herreview; NO-GO voor koppeling in `agent/lib.cjs`, productie, HA-praktijk of release |
