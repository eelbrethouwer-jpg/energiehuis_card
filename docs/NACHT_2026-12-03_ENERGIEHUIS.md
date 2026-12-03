# Nachtwerk Energiehuis, 3 december 2026

Basis: origin/main `d15be8b751227b251d3a1fccb249148cb3e56ec2` (v1.40.0). Geen PR's, geen merge naar main, geen tags, geen versiebump.
Alle commits hebben `[skip ci]`; push-triggers bestaan alleen voor `main` en `develop/v1.8.0`/`hotfix/v1.8.1-correct-code`, en na elke push waren de Actions-runs voor de SHA 0.
Er zijn geen Home Assistant-servicecalls, laadinstellingen, entiteiten, YAML of bestaande opslagsleutels gewijzigd. Alles is gebouwd en lokaal getest; niets is praktisch getest of gepubliceerd.

Deze integratiebranch (`nacht/energie-integratie2`) bevat alle onderstaande branches samengevoegd met een herbouwde bundel (`node scripts/build.cjs --write`).
De overige actieve trajecten (#95, #94, #87, #86, #64, #44, #24) zijn niet aangeraakt.

## Branches

| # | Branch | SHA | Doel |
|---|--------|-----|------|
| 1 | `nacht/energie-engines` | f7234f2d069a44460bb315b84792e5dc4fd916b6 | Causale batterijsimulatie-engine |
| 2 | `nacht/energie-laaduitleg` | 8e1a7fde12ad162494434bdb0c14179282287177 | Uitleg-engine bij laadplan + eigenschapstests |
| 3 | `nacht/energie-laaduitleg-ui` | 283658073d6878edceb829189cc2ad435f479a2f | Uitleg getoond in Laadverwachting |
| 4 | `nacht/energie-batterij-ui` | f6e467cfe6b592f9e5f70e3023717b917e8dd875 | Causale simulatie in de batterijpagina |
| 5 | `nacht/energie-historie-gaten` | 93426afeaa457a04b19c456d33bffddeca9c6861 | Fix: gat in sum-reeks niet over volgend tijdvak verdelen |
| 6 | `nacht/energie-integratie` | 9c101fa1881b27df12cd6655d20d8b65d16f5524 | Samenvoeging 3 + 4 + 5 |
| 7 | `nacht/energie-meterinconsistentie` | 4cfcc9e76780aa15e99b45cc54fedf7691315b23 | Melding bij inconsistente meters |
| 8 | `nacht/energie-contractopslag` | 0931c6ecf4eb243673a165b01b96ebad66e043e7 | Fix: dataverlies contractopslag |
| 9 | `nacht/energie-laden-failsafe` | 2077e296feb802523a9735f5c23f574a951d25f5 | Failsafe-tests Slim laden (alleen tests) |
| 10 | `nacht/energie-integratie2` | zie eindrapport | Samenvoeging 6 + 7 + 8 + 9 + dit document |

### 1. Causale batterijsimulatie (`battery-sim-engine.cjs`)
- Bevinding: `eh20Simulate` in modus `smart` gebruikt een percentiel over de hele dataset en de maximumprijs 24 uur vooruit (look-ahead). De UI mapt `smart` naar `peak`, dus het lek is slapend. Ongewijzigd gelaten vanwege goldens.
- Nieuw: beslissingen kennen alleen day-ahead-prijzen (voor 13:00 vandaag, daarna ook morgen); kostenbasis per opgeslagen kWh; degradatie per kWh; rendement; laad- en ontlaadvermogen; 1x40A-netlimiet 9,2 kW; ontbrekende uren geven geen actie; besparing per dag/maand/jaar (jaar alleen bij ≥28 dagen en ≥90% dekking); terugverdientijd; capaciteitsvergelijking.
- Bestanden: `src/engines/battery-sim-engine.cjs`, `tests/nacht-battery-sim-engine.test.cjs` (11), `scripts/build.cjs`, `tests/v2-pr3-engine-build.test.cjs`, bundel.
- Bewijs: mutatie van prijzen voorbij de kennishorizon en van P1 na t verandert beslissingen tot t niet; positieve controle toont het lek in de oude smart-modus.
- Risico: heuristiek (goedkoopste 25%, duurste 40% van het bekende venster) is een model, geen optimum.
- Reviewvragen: is 13:00 de juiste day-ahead-grens voor Zonneplan? Is de tolerantie/marge van 1,5 cent gewenst? Moet `smart` in `eh20Simulate` verwijderd worden?

### 2 + 3. Laaduitleg (`charge-explain-engine.cjs` en Laadverwachting)
- `eh17Plan` is met ~20.000 willekeurige gevallen gefuzzd: geen schendingen van 1x40A, tijdvenster, kWh-balans of overlap. Planner niet gewijzigd.
- Nieuw: uitleg per tijdvak (prijsrang, reden), besparing t.o.v. direct, eindmarge, vermogen dat nodig is om alsnog te halen, waarschuwingen (onbekende huisbelasting, ontbrekende prijsuren, negatieve prijzen, zonneladen zonder vergoeding, niet-passend). UI-blok "Waarom dit moment?" alleen-lezen.
- Bestanden: `src/engines/charge-explain-engine.cjs`, `src/legacy/03-energy-intelligence.js`, `tests/nacht-charge-explain.test.cjs` (6), `tests/browser/charge-explain.cjs`.
- Risico: tekst gebruikt lokale tijd via `toLocaleTimeString`; de prijsrang is binnen het venster tot vertrek.
- Reviewvragen: is de plaatsing in het Laadverwachting-paneel gewenst? Moeten waarschuwingen ook op Home?

### 4. Causale simulatie in batterijpagina
- Rendement-tab, onder de financiële sectie; gelabeld "Causale simulatie (zonder toekomstige prijzen)". Eerlijk bij onvoldoende dekking: geen jaarcijfer en geen terugverdientijd, reden zichtbaar. Bestaande cijfers ongewijzigd. Tikdoel 44 px, tabellen scrollen in eigen kader.
- Bestanden: `src/legacy/12-battery-forecast-ui.js`, `tests/browser/battery-causal.cjs`.
- Risico: verkoopprijs is de bestaande aanname (standaard 0,08), slijtage en aanschaf komen uit de bestaande invoer (alleen in de sessie).
- Reviewvragen: naast of in plaats van de bestaande simulatie tonen?

### 5. Historiegaten
- Defect: `ehCountersByWindow` rekende een sum-verschil over een ontbrekend tijdvak (HA zonder `change`) toe aan het volgende tijdvak: te hoge waarde in plaats van een gat. Fix: alleen tussen aaneengesloten tijdvakken (uur/dag/maand, DST-veilig).
- Bestanden: `src/legacy/01-history-analytics.js`, `tests/nacht-history-gaps.test.cjs` (4; 3 faalden vóór de fix).
- Risico: strenger; records zonder `sum` breken de reeks, dus bij oude HA sneller gaten.

### 7. Meterinconsistentie
- `ehEnergyBuckets` zet `inconsistent` als import−export+zon−laden < −0,1 kWh; getallen ongewijzigd (nog steeds 0). Historie huisverbruik toont een rustige melding.
- Bestanden: `src/legacy/01-history-analytics.js`, `src/legacy/02-card-shell.js`, `tests/nacht-meter-inconsistency.test.cjs` (3), `tests/browser/meter-inconsistency.cjs`.
- Risico: de drempel 0,1 kWh is een keuze; de Balans-pagina heeft een eigen kwaliteitsmodel en is niet aangepast.
- Reviewvragen: drempel; moet de melding ook in de Balans?

### 8. Contractopslag
- Defect: één ongeldig contract of corrupte JSON gaf een lege lijst en de volgende save overschreef alle contracten. Fix: `ehCompareRecover` leest tolerant, meldt overgeslagen contracten en bewaart het origineel eenmalig onder de nieuwe additieve sleutel `energiehuis.electricity-contracts.v1.unreadable-backup`. De hoofdsleutel en het exportformaat zijn ongewijzigd.
- Bestanden: `src/legacy/13-contracts.js`, `tests/nacht-contract-storage.test.cjs` (7).
- Risico: een oud contract zonder `exportFee` wordt overgeslagen en gemeld, niet met 0 aangevuld (bewust).
- Reviewvragen: is een extra opslagsleutel voor de backup acceptabel? Wil je een migratie met standaardwaarden?

### 9. Failsafe-tests Slim laden
- Alleen tests (10): bediening standaard uit; start geblokkeerd bij ontbrekende/stale/toekomstige P1- of Alfen-meting of verbroken verbinding; onbekende huisbelasting = 2000 W aangenomen en gemarkeerd; ontbrekende SOC valt terug op 30 kWh, niet op vol; ongeldige invoer geeft een fout; ontbrekende prijzen geen verzonnen plan; centenprijs niet omgerekend; zon zonder prognose een fout; huis 9 kW geen plan.
- Bestand: `tests/nacht-charge-failsafe.test.cjs`.

## Testbewijs (integratie2)
Zie het eindrapport voor de definitieve aantallen op de integratie2-HEAD: Node-suite in `TZ=UTC` en `TZ=Europe/Amsterdam` (600/600 vóór dit document; baseline main 559), `node scripts/build.cjs --check`, `node --check energiehuis-card.js` en alle lokaal draaiende Chromium-suites onder `tests/browser/`.

## Niet te bewijzen zonder echte HA / iPhone
- Gedrag van de gekoppelde HA-scripts en of Alfen Active Load Balancing de 1x40A daadwerkelijk afdwingt (de frontend doet dat niet).
- Hoe jouw integraties `unavailable`/`unknown` rapporteren en de werkelijke vertraging van sensoren.
- De werkelijke huisbelasting: bij onbekende meting is 2000 W een aanname.
- Recorder-langetermijnstatistieken in de echte installatie (aanwezigheid van `change`/`sum`, resets, gaten).
- Day-ahead-publicatietijd en het tarief van de echte leverancier; echte terugleververgoeding en saldering.
- Werkelijke batterijprestaties, degradatie en rendement (alleen simulatie).
- Weergave op iPhone/Safari (WebKit-suites zijn NIET UITGEVOERD), safe areas, tikdoelen op een echt scherm, PWA.
- CI-uitkomsten (GitHub Actions is bewust niet gebruikt).
- Praktijktest van de meterinconsistentie-melding met echte, inconsistente meters en van de contract-backup in een echte browser.
