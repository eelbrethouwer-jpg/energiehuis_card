# Energy Agent BETA — installatie en gebruik

**Nieuw in 0.5.0-beta.3:** vijf tabbladen (Overzicht, Slim laden, Prognose, Leren, Beheer), herstelde Zonneplan-prijsverwerking, 30/40 kWh-sessies met reden, automatische Cupra/Alfen-herkenning, historie-import, jaarbudget met voorlopig seizoensprofiel. Installatie en upgrade: docs/predictive-intelligence/INSTALLATIE-UPGRADE-BETA-3.md. Repository-URL: `https://github.com/eelbrethouwer-jpg/energiehuis_card#beta-apps`.

## Installeren (4 handelingen)
1. **Instellingen → Add-ons → Add-on store → ⋮ → Repositories** en voeg toe:
   `https://github.com/eelbrethouwer-jpg/energiehuis_card#beta-apps`
   (repository *Energiehuis Beta apps*: biedt uitsluitend de Beta aan; het deel na `#` is het betakanaal.)
2. Installeer **Energiehuis Energy Agent Beta**. Zet "Starten bij opstarten" naar eigen keuze (standaard handmatig).
3. Vul bij **Configuratie** in: `ha_token` (langdurig toegangstoken), controleer `entities_json` (zelfde sensoren als de productie-app; de prijssensor met `forecast`-attributen is nodig), en `charging_max_kw`, `departure_time`.
4. **Starten** en open **Energy Agent Beta** in de zijbalk (iPhone: Home Assistant-app → zijbalk).
Het token: maak bij voorkeur een aparte gebruiker en token. Een Home Assistant-token is **niet** technisch alleen-lezen; de app gebruikt alleen GET, maar dat is een eigenschap van de code, niet van het token.

## Wat je instelt voor echte gegevens
- `manual_needed_kwh` (standaard 30): de te laden netenergie voor het advies. Zolang de voertuigdefinities niet zijn bewezen (`definitions_proven: false`) is dit de enige bron voor de laadbehoefte en de pagina labelt het **"handmatig opgegeven"**. Zet leeg om alleen advies uit voertuiggegevens te willen (dan is het advies "onzeker" zolang die onbewezen zijn).
- `vehicle_entities_json`: koppel Cupra-entiteiten, bijvoorbeeld `{"socPct":"sensor.…","capacityKwh":"sensor.…","availableKwh":"sensor.…","targetPct":"sensor.…","odometerKm":"sensor.…","lastContact":"sensor.…","portalFile":"sensor.…","receipt":"sensor.…"}`. De drie tijd-sensoren moeten een ISO-tijdstempel als state hebben. Ontbrekende sensoren blijven zichtbaar ontbrekend. Zet `fields_from_vehicle_report` alleen aan als de velden aantoonbaar uit hetzelfde voertuigrapport komen.
- `history_backfill_days` (28): leest eenmalig recorderhistorie van de prijssensor in (alleen GET) zodat de prijsverwachting meteen een profiel heeft. Minimaal 7 dagen historie is nodig; korter = geen verwachting.

## Jaarbudget en seizoen (nieuw in beta.2)
Het maanddoel (`monthly_target_eur`, standaard € 200) is een **gemiddeld jaarbudget**, geen harde maandgrens: `annual_budget_eur` (standaard 2400; leeg = `monthly_target_eur` x 12). De pagina toont per maand het verwachte budget, de werkelijke kosten, de cumulatieve afwijking, de verwachte jaarkosten en het benodigde gemiddelde termijnbedrag, met label *schatting* of *werkelijk*.
- **Werkelijke kosten** = elektriciteit (netto, dus inclusief EV-laden en zonnepanelen) + gas + vaste kosten (alleen als `fixed_costs_included` uit staat). EV en zonnepanelen worden **nooit apart opgeteld**.
- **Voorschotten** zijn betaalde termijnen en geen kosten: `advance_monthly_eur` (vast bedrag) of `advance_payments_json` (`{"2026-10":200,...}`). De verrekeningsstand (voorschot min werkelijke kosten) staat los van de afwijking t.o.v. het budget.
- **Seizoensverdeling**: alleen uit echte gegevens. Zijn er volledige maanden voor alle 12 kalendermaanden, dan volgt de verdeling jouw eigen historie; anders kun je een profiel opgeven (`seasonal_profile_json`: 12 getallen jan t/m dec, bv. uit je jaaroverzicht); zonder beide verdeelt de Beta gelijkmatig en zegt dat erbij. Er wordt geen seizoenspatroon bedacht. **Sinds 0.5.0-beta.6:** zijn er 12 kalendermaanden eigen verbruik (live uit de statistieken of `historical_usage_json`), dan (maanden met minstens 80% bekende dagen tellen mee, omgerekend naar een gemiddelde per bekende dag) volgt de startverdeling die: per maand netto stroom x aangenomen stroomprijs plus gas x aangenomen gasprijs, alleen de verhouding telt. Een opgegeven `seasonal_profile_json` gaat voor; bij een onvolledig jaar blijft het voorlopige profiel. De bedragen komen pas uit echte kosten, dus de status blijft indicatief tot er meerdere echte maanden zijn.
- **Eigen historie (referentie)**: `historical_usage_json` (optioneel) bevat verbruik per kalendermaand uit eigen meterstanden (`historical-usage/1`: `gridImportKwh`, `gridExportKwh`, `practiceImportKwh`, `practiceExportKwh`, `gasM3`, met `knownDays` en `daysInMonth`). Onbekend is `null`, nooit 0; praktijkruimte wordt niet bij het net opgeteld; geldbedragen zijn niet toegestaan. De Beta toont dit alleen in Beheer en gebruikt het niet voor budget, prijs of laadadvies. Ongeldige invoer stopt de app met een melding die de sleutel noemt. Leeg = niet ingesteld.
**Eigen historie uit de statistieken (sinds 0.5.0-beta.5):** bij de dagelijkse import leest de Beta de uurstatistieken `energiehuis:p1_import_t1/_t2`, `energiehuis:p1_export_t1/_t2`, `energiehuis:practice_import` en `energiehuis:gas` (alleen lezen) en toont per kalendermaand de totalen over volledig bekende dagen. Een dag telt alleen als alle uren een rij hebben; `knownDays` is het minimum over de aanwezige kanalen. Is er geen bruikbare statistiek, dan geldt de optie `historical_usage_json`. Praktijkruimte wordt nooit bij het net opgeteld.

- `known_monthly_costs_json` (`{"2026-01":{"electricity":95,"gas":140,"fixed":30},...}`) vult verstreken maanden aan waarvan de agent geen meting heeft (bv. uit facturen); gemeten maanden gaan voor en de herkomst staat in de tabel.
- Met minder dan 3 volledige maanden is er geen bandbreedte en geen tempo-schatting: het verwachte jaar volgt dan het budget. Ontbrekende maanden worden tegen budget meegeteld en maken de betrouwbaarheid laag.
De bestaande productie-app rekent ongewijzigd met een maanddoel; die logica is bewust niet aangepast tot de Beta is geaccepteerd.

## Nieuwe opties in beta.3 (allemaal optioneel)
`contract_start_month` (JJJJ-MM, standaard 2026-11: maanden ervoor zijn een ander contract), `budget_year_follows_contract` (standaard aan: het budgetjaar loopt vanaf de contractmaand), `import_history` (standaard aan: historie-import uit de langetermijnstatistieken, alleen lezen). Cupra- en Alfen-sensoren worden automatisch herkend; wat niet of dubbelzinnig is, koppel je in `vehicle_entities_json`.

## Leeswijzer
- **Bevestigd** = tarief uit de prijssensor. **Verwacht** = mediaan van de afgelopen 28 dagen voor hetzelfde dagtype en uur; gestreepte balk met bandbreedte. Bekende prijzen gaan altijd voor.
- **Wachten** wordt alleen geadviseerd als de besparing ook in het pessimistische scenario ≥ € 1 is, er nog tijd is voor een herbeoordeling en het maximum (6) niet is bereikt. Er wordt nooit iets automatisch uitgesteld of gestart.
- **Leren**: adviezen worden vastgelegd op het beslismoment en later vergeleken met de werkelijke uurprijzen. Zonder genoeg testdagen staat er "geen leerresultaat".

## Gegevens
Alleen in `/data` van deze app: `beta-agent-state.json`, `beta-agent-state.history.json`, `beta-agent-state.audit.jsonl`, `beta-predictive.json`, `beta-runtime-config.json` (zonder token). Niets verlaat je systeem; geen externe AI of API.

## Terugdraaien
Stop en verwijder de Beta-app (of verwijder de repository-regel). De productie-app, de HACS-kaart, automatiseringen en entiteiten zijn niet gewijzigd; de Beta schrijft geen bestanden buiten haar eigen `/data`.

**Vergelijking met vorig jaar (sinds 0.5.0-beta.7):** op het tabblad Prognose vergelijkt de Beta vandaag, deze week, deze maand en het jaar tot nu met dezelfde periode vorig jaar, per kanaal (stroom, teruglevering, praktijkruimte apart, gas). Alleen uren die in beide periodes bekend zijn tellen mee; onder 80% overlap staat er onvoldoende gegevens en bij een gedeeltelijke dekking staat het aantal vergeleken uren erbij. Vandaag en week zijn op weekdag uitgelijnd. De gascorrectie voor de buitentemperatuur werkt alleen als de temperatuur ook van vorig jaar bekend is; anders staat er dat niet is gecorrigeerd. Het blijft advies: er wordt niets bediend.

## Persoonlijk energieadvies — ontwikkelkandidaat

De prognosepagina combineert de bestaande jaarvergelijking met een prijsrichting voor twee opeenvolgende vensters van 24 uur. Bekende tarieven gaan voor. Een richting verschijnt alleen bij voldoende dekking en gescheiden indicatieve bandbreedtes. De bestaande prijsverwachting gebruikt in deze kandidaat het eigen historische prijsprofiel. Een live weersverwachting is nog niet aangesloten.

De gasvergelijking schat het normale verbruik bij de werkelijk gemeten buitentemperatuur. Het model gebruikt eerdere volledige dagen, een basisverbruik en graaddagen met 18 °C als referentie. De laatste zeven volledige dagen worden buiten de training gehouden. De controle gebruikt een apart historisch deel. Bij onvoldoende historie, een zwak verband of temperaturen buiten het historische bereik wordt geen vergelijking getoond. Bewoning, warm water en thermostaatinstellingen kunnen verschillen verklaren.

Voor water kan optioneel `water_sources_json` worden ingevuld met de werkelijke statistiek-ID’s, bijvoorbeeld `{"history":["energiehuis:water"],"live":["sensor.watermeter_totaal"]}`. Dit zijn voorbeeldnamen. Controleer de ID’s in de eigen installatie. Alleen statistieken met eenheid m³ worden gebruikt. Zonder gekoppelde bron blijft water onbekend. Deze functie leest bestaande statistieken en importeert geen CSV in Home Assistant.

Alle adviezen zijn alleen-lezen. Er worden geen apparaten aangestuurd.

### Stroom bij buitentemperatuur, zonder auto

De kandidaat berekent per uur het totale verbruik achter de P1-meter als netafname min teruglevering plus AC-zonneproductie. Daar gaat de gemeten AC-laadenergie van de auto vanaf. Praktijkruimte en badkamer blijven inbegrepen als ze achter dezelfde P1-meter zitten. Losse praktijkmetingen worden niet nogmaals opgeteld.

Koppel alleen gecontroleerde cumulatieve kWh-statistieken via `electricity_sources_json`. Voorbeeld met plaatsaanduidingen die je moet vervangen:

```json
{"behindP1":true,"solar":{"history":[],"live":["sensor.gecontroleerde_pv_ac_kwh"]},"ev":{"history":[],"live":["sensor.gecontroleerde_alfen_kwh"]}}
```

Zet `behindP1` alleen aan als beide meters dezelfde aansluiting omvatten. Historische ID’s kunnen apart worden opgegeven. Uren met ontbrekende bronnen of onmogelijke energiebalansen worden overgeslagen. De temperatuurvergelijking gebruikt het totale verbruik zonder auto en dezelfde controles als het gasmodel. Zonder voldoende historie verschijnt geen temperatuuradvies.
