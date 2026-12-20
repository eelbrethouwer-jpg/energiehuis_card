# Praktijkacceptatieplan Energy Agent Beta

Doel: met echte gegevens vaststellen of prijsverwachting, laadadvies en leerfunctie bruikbaar zijn. Niets wordt bediend; alle stappen zijn waarnemen en vergelijken.

| Stap | Wat | Slaagcriterium | Wie |
|---|---|---|---|
| 0 | Installeren (DOCS.md), token, entiteiten. Productie-app blijft draaien. | Beta start; zijbalk toont "Energy Agent Beta"; productie-app ongewijzigd | Eelco |
| 1 | Prijzen: vergelijk de bevestigde balken met de Zonneplan-app voor vandaag/morgen | Uurprijzen komen overeen; ontbrekende kwartieren zichtbaar als gat of "deels bekend" | Eelco |
| 2 | Verwachting: kijk 3 dagen of de gestreepte balken (verwacht) in de buurt komen van de later bevestigde prijzen | Afwijking per uur ligt grotendeels binnen de getoonde band; zo niet: noteer de reden | Eelco/ChatGPT |
| 3 | Laadadvies met `manual_needed_kwh` 30/40: noteer elke avond het advies en wat je zelf deed | Advies is begrijpelijk; "wachten" komt niet vaker dan het maximum; laatste veilige start klopt met je vertrektijd | Eelco |
| 4 | Voertuigdata: koppel Cupra-sensoren; controleer per laag actueel/verouderd | Statussen kloppen met de werkelijkheid (bv. oud voertuigcontact = verouderd) | Eelco |
| 5 | Meetdefinities: vergelijk SoC, capaciteit en beschikbare energie over ≥ 3 volledige laadsessies | Alleen bij aantoonbaar consistente definities `definitions_proven` aanzetten | Eelco + ChatGPT |
| 6 | Kostenprognose vergelijken (GO 1): na maandeinde prognose vs werkelijk | Afwijking beoordeeld en vastgelegd | Eelco |
| 7 | Besparing aantonen (GO 2): per gevolgde sessie vergelijken met "direct laden" op uurmetingen | Alleen gevolgde, beoordeelde sessies tellen; verschil als schatting vermeld | Eelco |
| 8 | Voorspellingen leren (GO 3): na ≥ 10 dagen backtest en beoordeelde adviezen bekijken | Model aantoonbaar beter dan baseline, of expliciet "geen bewezen verbetering" | ChatGPT/Codex |
| 8b | **Jaarbudget en seizoen**: stel `annual_budget_eur` 2400 in; vul `advance_monthly_eur` (je termijnbedrag) en, uit je facturen, `known_monthly_costs_json` voor verstreken maanden; vul bij voorkeur `seasonal_profile_json` uit je jaaroverzicht | Per maand budget/werkelijk/cumulatieve afwijking kloppen met je facturen; de seizoensverdeling is *opgegeven* of *eigen historie* (niet 'gelijkmatig' tenzij bewust); voorschot en werkelijke kosten staan gescheiden; verwacht jaar en termijnbedrag zijn gelabeld als schatting en wijken verklaarbaar af van de leveranciersraming | Eelco + ChatGPT |
| 9 | Stop/terugdraaien (zie DOCS.md) | Productie-app, kaart en automatiseringen onaangeroerd | Eelco |

Alle vijf R2-bevindingen (OPEN-PUNTEN-BETA.md) blijven in elke stap open totdat ze afzonderlijk door de eigenaar zijn afgehandeld. Een geslaagde acceptatie is geen productie-GO.

## Rollback
1. Beta stoppen en verwijderen (Instellingen → Add-ons). 2. Repository-regel met `#feature/energy-agent-beta-20261220` verwijderen. 3. Er zijn geen wijzigingen in dashboards, automatiseringen, helpers, `.storage` of de productie-app om terug te draaien; de enige bestanden staan in de eigen datamap van de Beta (verdwijnt met de app).
