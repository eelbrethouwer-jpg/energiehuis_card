# Overdracht nachtopdracht — EV Intelligence & Energy Price Intelligence

Alleen lokaal werk. Niets gepusht, geen PR geopend, geen CI gestart, geen merge/tag/release, geen HA-servicecall, geen apparaatbediening, geen externe API, geen credentials.

## 1. Gecontroleerde basis
- `origin/main` = **`03b943fac8dbe04a2790a31d6c81d5bbaa0ab7e8`** (merge PR #122, release 1.47.0). Opnieuw opgehaald bij aanvang; ongewijzigd t.o.v. de eerder gecontroleerde SHA.
- Open PR's gelezen (alleen lezen): #125, #124, #123, #118, #117, #113, #99, #95, #94, #87, #86, #64, #24. Niets gewijzigd.
- Overlap: zie §7.

## 2. Lokale branches en commits (alle gebaseerd op main `03b943f`)
| Branch | Commit | Inhoud |
|---|---|---|
| `feature/ev-intelligence-validator-20261219` | `0a69cb7` | A1 datavalidatie + A2 rekenfuncties + 16 tests |
| `feature/price-forecast-planner-20261219` | `a481e2e` | B1 prijsverwachting + B2 laadadviseur + B4 evaluatie/backtest + 35 tests |
| `feature/predictive-charging-integration-20261219` | `375c45d` (code), daarna alleen documentatie (branch-HEAD) | A + B samengevoegd + read-only samenstelling (C) + 7 koppelingstests + deze documenten |

Aanbevolen aanbieding als draft-PR's: eerst A en B als twee afzonderlijke, onafhankelijke PR's (geen gedeelde bestanden); de integratiebranch pas daarna.

## 3. Wat is gebouwd (alles zuivere modules in `agent/predictive/`, buiten de HACS-bundel en buiten de app-runtime)
**A1 `vehicle-validator.cjs`** — per veld en per tijdlaag (voertuigrapportage, portaalbestand, ontvangst in HA, veldmeting) de status `current | stale | unknown | unavailable | conflicting | unverifiable`. Ontbrekend wordt nooit nul. Toekomstige tijdstempels en een omgekeerde tijdketen zijn tegenstrijdig. Een actuele portaalverbinding maakt oude voertuigdata niet actueel. SoC, capaciteit en beschikbare energie worden pas aan elkaar gekoppeld als `definitionsProven` is gezet; het voorbeeld 58,95 kWh / 50,8 kWh / 92% wordt "niet verifieerbaar" (86,2% impliciet) en leidt tot geen gezondheidsconclusie.
**A2 `ev-intelligence.cjs`** — benodigde laadenergie (alleen met bewezen definities en actuele data), laadrendement en -verlies per sessie (alleen dezelfde sessie-id en vergelijkbare meetmomenten), verbruik en kosten per 100 km (minimaal 20 km, teller mag niet teruglopen), capaciteitsontwikkeling (alleen "gerapporteerd", minimaal 8 punten en 60 dagen).
**B1 `price-forecast.cjs`** — eenvoudig en uitlegbaar: mediaanprofiel per dagtype (werkdag / weekend of Nederlandse feestdag) en lokaal uur uit de eigen prijshistorie van de laatste 28 dagen, uitsluitend uit data vóór het beslismoment. Bekende prijzen gaan altijd voor en worden nooit overschreven. Uuraggregatie van kwartierprijzen (een onvolledig uur ontbreekt), negatieve en nulprijzen blijven staan, zomer- en wintertijd via de bestaande `energy/time.cjs`. Horizon: 0 uur onder 7 dagen historie, 48 uur standaard, tot 72/120 uur alleen als een wind-/zongevoeligheid in de historie is aangetoond (minimaal 14 dagen gekoppelde uren, |r| ≥ 0,3). Onbetrouwbare weersverwachting wordt genegeerd en benoemd. Bandbreedte uit het interkwartielbereik, groeiend met de afstand.
**B2 `charging-advisor.cjs`** — uitkomsten `NOW_OR_KNOWN_WINDOW`, `WAIT_AND_RECHECK`, `UNCERTAIN` en `NO_CHARGE_NEEDED`; altijd `automaticAction:false`. Laatste veilige laadstart met configureerbare marge. Vergelijkt een verwachte sessie met de **beste bekende haalbare sessie** (goedkoopste bekende kwartier-/uurvakken), niet met de huidige prijs. Wachten alleen als de besparing ook in het **pessimistische** scenario ≥ drempel (standaard € 1,00) is, er nog tijd is voor een herbeoordeling, het maximum aantal wachtrondes (6) niet is bereikt en de verwachting betrouwbaar is. Terugval op het bestaande gedrag (bekend venster) bij geen of onbetrouwbare verwachting. Wachten op nog niet gepubliceerde bevestigde prijzen is een apart, veilig geval. Kosten per sessie van 30 en 40 kWh op de werkelijke kwartierprijzen.
**B4 `forecast-evaluation.cjs`** — beslismomentrecords (bevroren; een later gemaakte verwachting wordt geweigerd), evaluatie achteraf (MAE, bias, aandeel binnen de band, werkelijke kosten van het geadviseerde blok, redenen), chronologische backtest tegen een baseline die alleen bekende prijzen gebruikt (laatste bekende dag herhalen). Zonder minimaal 10 testdagen: `insufficient_data`, geen leerresultaat. Verbetering alleen als *voorstel*; de module wijzigt niets zelf.
**C `snapshot.cjs`** — read-only samenstelling validator → EV-engine → prijsverwachting → adviseur met labels `measurement | estimate | forecast | known | missing`; hergebruikt `energy/prices.cjs` (`priceSlots`, `priceHealth`) en `energy/time.cjs`. Dit is het gegevenscontract voor Energy Agent en dashboard.

## 4. Niet gebouwd (eerlijk)
- **Alle dashboardkaarten en screenshots.** De door ChatGPT gedeelde ontwerpen (twee `library/share`-links) waren niet toegankelijk (privé, inlog) en zijn niet aangeleverd. Zonder ontwerp is er bewust geen eigen vormgeving gemaakt. Zodra de afbeeldingen er zijn: kaarten bouwen op `snapshot.cjs`, en screenshots op 390/768/1280 px naast het origineel. A3 en B3 zijn daarom open.
- **A4 koppeling in `agent/lib.cjs` en de runtime** — bewust niet gedaan (overlap met #117 en #124). `snapshot.cjs` is zo opgezet dat de koppeling later één aanroep is.
- **Vehicle Data Provider** (mapping van HA-entiteiten naar `fields`/`times`) en **Energy Market Data Provider** (ENTSO-E, landelijke wind-/zonprognoses): niet gebouwd; geen toegestane bron, geen credentials. Er is geen bron voor wind/zon aangesloten, dus de weerinvloed staat uit tot er historie en een prognosebron zijn.
- **Zonne-opbrengst en minimale actieradius/reserve in de adviseur** (B2): niet gebouwd; de bestaande `charging.cjs`/`compareCharging` kent zon al. Voor een volgende ronde.
- **Opslag van beslismomentrecords**: de evaluatie is puur; de agent moet de records bewaren (bestaande `JsonStore`), nog niet gekoppeld.
- Hergebruik voor thuisbatterij, vloerverwarming en Daikin: de prijsverwachting is generiek (uurprijzen in, uurprijzen met band uit) maar niet specifiek getest voor die toepassingen.

## 5. Tests (lokaal, Node 22.23.5; Node 24 niet beschikbaar)
| Controle | Resultaat |
|---|---|
| `node scripts/build.cjs --check` | PASS, bundel byte-identiek (SHA-256 `043a1c46…220c`); `scripts/build-agent-app.cjs --check` PASS |
| `node --check energiehuis-card.js` | OK |
| `TZ=UTC node --test tests/*.test.cjs` (integratiebranch) | 783 tests, 781 geslaagd, 0 gefaald, 2 overgeslagen |
| `TZ=Europe/Amsterdam node --test tests/*.test.cjs` | 783 tests, 783 geslaagd, 0 gefaald, 0 overgeslagen |
| Ongewijzigde basis `03b943f` (UTC) | 725 tests, 723 geslaagd, 0 gefaald, 2 overgeslagen — de 2 overgeslagen tests zijn dus bestaand gedrag, geen regressie |
| Nieuwe tests | 58: `ev-intelligence` 16, `price-forecast` 13, `predictive-charging` 22, `predictive-snapshot` 7 |
| Playwright-browsertests | **niet uitgevoerd**: er is geen UI-wijziging; de bundel is ongewijzigd |
| GitHub Actions | niet gebruikt en niet gecontroleerd |

Gedekt: ontbrekende sensoren, verouderde/tegenstrijdige/toekomstige voertuigdata, onbetrouwbare accustatus, ontbrekende prijzen en kwartieren, negatieve en nulprijzen, uuraggregatie, zomer-/wintertijd (23/25-uursdag), onbetrouwbare weersverwachting, onverwachte prijsstijging bij herbeoordeling, onvoldoende laadtijd, afwijkend laadvermogen, onbekende vertrektijd, terugval op bestaand gedrag, laadsessieanalyses, geen look-ahead, afwezigheid van netwerk-/bestands-/servicecalls in de modules. Niet gedekt: HA-praktijk, browser, configuratiecompatibiliteit met een echte `config.json` (modules lezen geen config).

## 6. Home Assistant-configuratie voor praktijkvalidatie (later, niet nu)
Geen persoonlijke entiteitsnamen in de repo. Lokaal te bepalen door de eigenaar: (1) entiteiten voor SoC, capaciteit, beschikbare energie, laaddoel, kilometerstand en de drie tijdstempels (laatste voertuigcontact, aanmaak portaalbestand, ontvangst); (2) de prijssensor met `forecast`-attributen (bestaat al); (3) laadpaal-energie (Alfen) en Cupra-geladen-energie met een gemeenschappelijke sessie-id of een aantoonbaar gelijk meetvenster; (4) vertrektijd en maximaal laadvermogen als expliciete instellingen; (5) bewijs dat SoC, capaciteit en beschikbare energie dezelfde definitie volgen (`definitionsProven`), bijvoorbeeld uit minimaal enkele volledige laadsessies; (6) optioneel later een landelijke wind-/zonprognose-sensor en `nextKnownPriceAt` (moment waarop nieuwe prijzen verschijnen).

## 7. Overlap met open PR's (niets gewijzigd)
- **#117** wijzigt `agent/energy/prices.cjs`, `charging.cjs`, `forecast.cjs`, `lib.cjs`, `planning.cjs`: de publieke functies `priceSlots`/`priceHealth` blijven gelijk (alleen interne duur-afleiding), dus `snapshot.cjs` blijft compatibel; koppeling in `lib.cjs` pas na #117.
- **#123** (`agent/energy/forecast.cjs`), **#124** (`agent/lib.cjs`), **#118** (`doctor.cjs`): geen gedeelde bestanden met deze branches.
- **#86** (kwartierprijsvoorspelling uit eigen sensor, `src/engines/quarter-engine.cjs`, `20-quarter-prices.js`): ander gebied (kaart); hergebruik van dezelfde veldherkenning is behouden via `energy/prices.cjs`.
- **#125** voegt een engine toe aan `src/engines/` zonder het manifest in `scripts/build.cjs` bij te werken (10 testfouten): mijn modules staan daarom bewust **buiten** `src/engines/`.

## 8. Openstaande bevindingen en risico's (zelfreview)
1. Het prijsmodel is een profielmediaan, geen marktmodel: bij een regimewissel (storm, gasprijs) zakt de kwaliteit; alleen de bandbreedte en de pessimistische drempel vangen dat op. De bandbreedte is niet gekalibreerd.
2. Zonder aangesloten wind-/zonbron is de horizon ten hoogste 48 uur en nooit voorbij de beschikbare historie.
3. `definitionsProven` staat standaard uit: tot Eelco de meetdefinities bewijst geeft de adviseur voor voertuiggegevens `UNCERTAIN` (veilige standaard).
4. `WAIT_AND_RECHECK` vereist dat de agent daadwerkelijk opnieuw beoordeelt vóór `recheckAt`; die planning is niet gebouwd. Zonder herbeoordeling blijft het bij advies.
5. De evaluatie bewijst nog niets: er is geen echte historie; de backtest-test gebruikt synthetische gegevens.
6. Uurprijzen in de verwachting tegenover kwartierprijzen in de bekende vakken: kostenvergelijking is eerlijk per vak, maar de verwachte sessie kent geen kwartiernauwkeurigheid.
7. De UI-eis (ontwerpen overnemen) is niet uitgevoerd; geen screenshots.

## 9. Advies per onderdeel (voor de volgende acceptatiefase)
| Onderdeel | Advies |
|---|---|
| A1/A2 voertuigvalidatie en rekenfuncties | **GO met opmerkingen** (zelfstandige review; geen koppeling) |
| B1/B2/B4 prijsverwachting, adviseur, evaluatie | **GO met opmerkingen** (alleen als modules; model-kwaliteit onbewezen, geen praktijkdata) |
| C read-only samenstelling | **GO met opmerkingen** voor review; **NO-GO** voor koppeling in `lib.cjs` tot #117/#124 zijn afgehandeld |
| A3/B3 dashboard | **NO-GO / niet gebouwd** (ontwerpen niet beschikbaar) |
| Praktijkvalidatie in HA | **NO-GO** tot eigenaar de configuratie in §6 heeft vastgesteld |
