# Changelog Energy Agent BETA
## Niet uitgebracht
- Seizoensbudget: zijn er 12 kalendermaanden eigen verbruik (minstens 80% van de dagen bekend, omgerekend naar een gemiddelde per bekende dag) (uit `energiehuis:*` of `historical_usage_json`), dan is de startverdeling van het jaarbudget daaruit afgeleid in plaats van het algemene voorlopige profiel. Indicatie per maand = netto stroom x aangenomen stroomprijs (0,28 €/kWh) + gas x aangenomen gasprijs (1,25 €/m³); alleen de verhouding telt, het is geen bedrag. Een eigen `seasonal_profile_json` gaat voor; bij een onvolledig jaar (ontbrekende maand, onbekend kanaal of te weinig bekende dagen) blijft het voorlopige profiel. Het blijft indicatief: groen kan alleen met echte kosten. Daarna wordt de verdeling per maand bijgesteld met eigen volledige maanden zoals eerder.
## 0.5.0-beta.5
- Eigen historie leest de Beta nu zelf uit de langetermijnstatistieken `energiehuis:*` (gas, netafname T1+T2, teruglevering T1+T2, praktijkruimte), alleen lezen en dagelijks bij de import. Per maand alleen volledig bekende dagen; onbekend blijft onbekend. De app-optie `historical_usage_json` blijft als terugval.
## 0.5.0-beta.4
- Optie `historical_usage_json`: eigen maandverbruik als referentie in Beheer (alleen lezen, geen invloed op budget, prijs of advies). Leeg = geen paneel; ongeldige invoer stopt de app met een melding die de sleutel noemt.
## 0.5.0-beta.3
- Vijf tabbladen met onderste navigatie; Zonneplan-prijzen herstelt (1e-7 euro, veldnamen, tijdzones) met diagnose; sessies van 30/40 kWh met haalbaar/onhaalbaar/niet te beoordelen en reden; Cupra/Alfen-herkenning; historie-import (alleen lezen, idempotent); jaarbudget met voorlopig, bijstellend seizoensprofiel en contractjaar; bevindingenregister met JSON-export.
## 0.5.0-beta.2
- Jaarbudget met seizoensverdeling: € 200 is een gemiddelde (€ 2.400 per jaar). Per maand budget, werkelijk, cumulatieve afwijking, verwacht jaar, benodigd termijnbedrag; voorschotten gescheiden van kosten; schattingen gelabeld.
## 0.5.0-beta.1
- Eerste Beta: voorspellende laag (prijsverwachting, laadadvies, EV-validatie, evaluatie/backtest) naast de ongewijzigde Energy Agent-runtime. Alleen lezen.
