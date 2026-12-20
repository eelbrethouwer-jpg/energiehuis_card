# Energy Agent BETA — installatie en gebruik

## Installeren (4 handelingen)
1. **Instellingen → Add-ons → Add-on store → ⋮ → Repositories** en voeg toe:
   `https://github.com/eelbrethouwer-jpg/energiehuis_card#feature/energy-agent-beta-20261220`
   (het deel na `#` is de betakanaal-branch; zo ziet Home Assistant alleen betaversies. Voeg de repository niet óók zonder `#branch` toe als je het productiekanaal niet wilt mengen.)
2. Installeer **Energiehuis Energy Agent Beta**. Zet "Starten bij opstarten" naar eigen keuze (standaard handmatig).
3. Vul bij **Configuratie** in: `ha_token` (langdurig toegangstoken), controleer `entities_json` (zelfde sensoren als de productie-app; de prijssensor met `forecast`-attributen is nodig), en `charging_max_kw`, `departure_time`.
4. **Starten** en open **Energy Agent Beta** in de zijbalk (iPhone: Home Assistant-app → zijbalk).
Het token: maak bij voorkeur een aparte gebruiker en token. Een Home Assistant-token is **niet** technisch alleen-lezen; de app gebruikt alleen GET, maar dat is een eigenschap van de code, niet van het token.

## Wat je instelt voor echte gegevens
- `manual_needed_kwh` (standaard 30): de te laden netenergie voor het advies. Zolang de voertuigdefinities niet zijn bewezen (`definitions_proven: false`) is dit de enige bron voor de laadbehoefte en de pagina labelt het **"handmatig opgegeven"**. Zet leeg om alleen advies uit voertuiggegevens te willen (dan is het advies "onzeker" zolang die onbewezen zijn).
- `vehicle_entities_json`: koppel Cupra-entiteiten, bijvoorbeeld `{"socPct":"sensor.…","capacityKwh":"sensor.…","availableKwh":"sensor.…","targetPct":"sensor.…","odometerKm":"sensor.…","lastContact":"sensor.…","portalFile":"sensor.…","receipt":"sensor.…"}`. De drie tijd-sensoren moeten een ISO-tijdstempel als state hebben. Ontbrekende sensoren blijven zichtbaar ontbrekend. Zet `fields_from_vehicle_report` alleen aan als de velden aantoonbaar uit hetzelfde voertuigrapport komen.
- `history_backfill_days` (28): leest eenmalig recorderhistorie van de prijssensor in (alleen GET) zodat de prijsverwachting meteen een profiel heeft. Minimaal 7 dagen historie is nodig; korter = geen verwachting.

## Leeswijzer
- **Bevestigd** = tarief uit de prijssensor. **Verwacht** = mediaan van de afgelopen 28 dagen voor hetzelfde dagtype en uur; gestreepte balk met bandbreedte. Bekende prijzen gaan altijd voor.
- **Wachten** wordt alleen geadviseerd als de besparing ook in het pessimistische scenario ≥ € 1 is, er nog tijd is voor een herbeoordeling en het maximum (6) niet is bereikt. Er wordt nooit iets automatisch uitgesteld of gestart.
- **Leren**: adviezen worden vastgelegd op het beslismoment en later vergeleken met de werkelijke uurprijzen. Zonder genoeg testdagen staat er "geen leerresultaat".

## Gegevens
Alleen in `/data` van deze app: `beta-agent-state.json`, `beta-agent-state.history.json`, `beta-agent-state.audit.jsonl`, `beta-predictive.json`, `beta-runtime-config.json` (zonder token). Niets verlaat je systeem; geen externe AI of API.

## Terugdraaien
Stop en verwijder de Beta-app (of verwijder de repository-regel). De productie-app, de HACS-kaart, automatiseringen en entiteiten zijn niet gewijzigd; de Beta schrijft geen bestanden buiten haar eigen `/data`.
