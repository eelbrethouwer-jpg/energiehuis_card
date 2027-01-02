# Changelog Energy Agent BETA
## 0.5.0-beta.27
- Nieuw op Overzicht: het blok "Wasmachine en vaatwasser". Je kiest een programma en ziet het voordeligste startmoment voor morgenochtend (start tussen 06:00 en 12:00), met het verschil in euro ten opzichte van nu starten. Alleen met bevestigde Zonneplan-prijzen; het verbruik per programma is een vaste aanname, dus het is een schatting. Er wordt niets geschakeld (#188).
## 0.5.0-beta.26
- Is het bestand met laadadviezen beschadigd (afgekapt of leeg), dan start de app nu gewoon en maakt hij nieuwe adviezen. Onder Beheer → Diagnostiek staat dat eerdere adviezen en leerresultaten niet gelezen konden worden; het oude bestand blijft onder een andere naam bewaard (#186).
## 0.5.0-beta.25
- Sluipverbruik werkt nu ook als de huissensor 's nachts niets meldt. Ontbrekende kwartieren worden berekend uit net min laadpaal, alleen als de zon onder is en altijd zonder praktijkruimte. Per nacht staat erbij hoeveel kwartieren berekend zijn; ze worden niet als meting bewaard (#182).
- Krijgt een kanaal een andere sensor, dan wordt het opnieuw uit de recorder gelezen, alleen in lege kwartieren. Na deze update gebeurt dat één keer voor alle kanalen (#182).
- Duidelijkere reden per nacht, zoals "huissensor had geen metingen" (#182).
- Nieuw advies als de huissensor in vijf of meer van de laatste zeven nachten zwijgt (#182).
## 0.5.0-beta.24
- Sluipverbruik: laadt de auto een deel van de nacht, dan telt de rest van de nacht mee zodra er minstens 2 uur achter elkaar overblijft. Een kwartier voor en na het laden vervalt ook. Onbekend laden telt nooit als niet laden.
- Korte nachten worden vergeleken met hetzelfde tijdvak van eerdere nachten, zodat ze geen valse stijging geven.
- Nieuw onder **Energie nu**: per nacht of hij meetelt en zo niet, waarom niet.
- Hersteld: een sensor die later is ingesteld, zoals de praktijkmeter, wordt alsnog uit de recorder gelezen. Bij de eerste start na deze update worden lege kwartieren één keer aangevuld (alleen lezen).
- Nieuwe optie `publish_standby_snapshot` (standaard uit): sluipverbruik als HA-sensor. Daarvoor is integratie `energiehuis_energy_agent` 0.7.0 nodig.
## 0.5.0-beta.23
- Nieuw: sluipverbruik. Per week het laagste huisverbruik tussen 00:00 en 06:00, zonder nachten waarin de auto laadde. Bij een blijvende stijging van ongeveer 35 W of meer komt er een advies. Elke nacht wordt vergeleken met dezelfde weekdag. Zonder genoeg vergelijkbare nachten komt er geen oordeel.
- Hersteld: bij het eenmalig inlezen van oude gegevens viel per dag een kwartier weg.
## 0.5.0-beta.22
- Nieuwe optie `publish_boiler_snapshot` (standaard uit): gas van de cv-ketel met verdeling (vandaag, gisteren, gemiddeld) en het geschatte aantal douches als vijf HA-sensoren. Daarvoor is integratie `energiehuis_energy_agent` 0.6.0 nodig. Douchetijden verlaten de app niet.
- Hersteld: zolang het gewone gastempo niet geleerd is, zijn douches tijdens verwarmen onbekend in plaats van 0.
## 0.5.0-beta.21
- Nieuw op Overzicht: de cv-ketel. Gas per dag verdeeld in verwarming, waarschijnlijk warm water en onduidelijk (schatting, samen het dagtotaal), met eerste start, aantal keer aan en totale tijd.
- Schatting van het aantal douches per dag, met tijdstip en ongeveer hoelang, afgeleid uit het gas voor warm water.
- Advies om de ketelinstellingen te controleren als er op minstens drie van de laatste zeven dagen veel korte verwarmingsbeurten zijn.
- Het gas voor verwarming wordt apart vergeleken met de buitentemperatuur. Zodra dat kan, vervangt het de vergelijking van al het gas, zodat warm water niet meer stoort.
- De Beta leest hiervoor `binary_sensor.ketel_verwarmt_woonkamer` en `sensor.gas_meter_gas`, alleen lezen.
## 0.5.0-beta.20
- Nieuwe optie `publish_floor_snapshot` (standaard uit): verbruik en kosten van de badkamervloer (vandaag, gisteren, gemiddeld per dag, deze maand) en de praktijkverwarming als tien HA-sensoren. Daarvoor is integratie `energiehuis_energy_agent` 0.5.0 nodig. Te weinig gegevens is onbekend, nooit 0.
## 0.5.0-beta.19
- Nieuw op Overzicht: het geschatte stroomverbruik van de elektrische badkamervloer (vandaag, gisteren, gemiddeld per dag), met bandbreedte, aantal keer aan, minuten en kosten. Bij te weinig metingen staat er "leert nog", nooit 0.
- Praktijk: verwarming apart van andere apparaten als dat aantoonbaar kan, anders "praktijk totaal".
- Nieuwe adviezen: badkamerverbruik per dag, meer of minder dan normaal bij vergelijkbare instelling en buitentemperatuur, het effect van een andere instelling, en een melding als de praktijk verwarmingsvermogen gebruikt terwijl het er al warmer is dan ingesteld.
- Hiervoor zijn vier template-helpers in Home Assistant nodig (zie DOCS). Zonder die helpers blijft het badkamerverbruik leeg; de rest werkt gewoon door. De Beta bedient niets.
## 0.5.0-beta.18
- Vergelijking met vorig jaar houdt rekening met de kou. Gas wordt gecorrigeerd met de landelijke temperatuur van Open-Meteo als de eigen buitensensor vorig jaar niet kent; het gecorrigeerde cijfer staat in de titel. Alleen een verschil vanaf 15% na correctie heet nog goed of let op.
- Stroomafname en praktijkruimte zijn een neutrale mededeling met de buitentemperatuur van beide jaren, niet gecorrigeerd voor weer (en autoladen). De sensor voor de jaarvergelijking toont dezelfde toelichting.
- Met `weather_forecast` aan is er één extra openbare aanvraag per zes uur (vaste punten, geen eigen gegevens).
## 0.5.0-beta.17
- Nieuwe optie `publish_price_snapshot` (standaard uit): de verwachte uurprijzen met bandbreedte en de gemeten fout van de laatste dagen als `sensor.energiehuis_energy_agent_prijsverwachting`. Daarvoor is integratie `energiehuis_energy_agent` 0.4.0 nodig. De voorspelling zelf is niet veranderd.
## 0.5.0-beta.16
- Hersteld: verbruik van de praktijkruimte wordt niet meer als ongewoon huisverbruik gemeld. Telt de huissensor de praktijk mee, dan gaat die er eerst af, ook in de vergelijking met de buitentemperatuur (#169).
- Ontbreekt `practice` in `entities_json`, dan leest de Beta `sensor.praktijkruimte_kwh_meter_vermogen`. Een eigen instelling blijft staan (#169).
- Een melding over ongewoon verbruik verdwijnt zodra het voorbij is, in plaats van een dag te blijven staan (#169).
## 0.5.0-beta.15
- Ook gas en huisverbruik (zonder auto) worden vergeleken met andere dagen bij dezelfde buitentemperatuur, zowel bij minder als bij meer verbruik. Gas vanaf 12% verschil, stroom vanaf 15%, en alleen als het duidelijk meer is dan de gewone schommeling (#167).
- Onder Adviezen staat uitklapbaar hoe het ervoor staat met gas, praktijk en huis. De adviezensensor werkt zonder nieuwe versie van de integratie (#167).
## 0.5.0-beta.14
- Nieuw advies: gebruikte de praktijkruimte meer of minder stroom dan normaal bij deze buitentemperatuur? De Beta leert uit minstens 21 volledige dagen en meldt alleen duidelijke verschillen. Ontbreken gegevens, dan staat dat er (#165).
- Het tabblad Overzicht toont een blok Adviezen: praktijk en weer, vergelijking met vorig jaar, ongewoon verbruik en zonneoverschot. Verlopen en dubbele adviezen vallen weg (#165).
- Nieuwe optie `publish_advice_snapshot` (standaard uit): dezelfde adviezen als `sensor.energiehuis_energy_agent_adviezen`. Daarvoor is integratie `energiehuis_energy_agent` 0.3.0 nodig (#165).
- De bestaande aanvraag bij Open-Meteo vraagt ook de buitentemperatuur op. Er gaan nog steeds geen eigen gegevens mee.
## 0.5.0-beta.13
- Prijsverwachting leert van recente prijzen, wind en zon. Elke dag worden drie methoden nagerekend; een uitgebreidere methode wordt alleen gebruikt als de fout aantoonbaar kleiner is. Prognose toont de verwachte wind en zon per dag, Leren de fout per methode (#162).
- Nieuwe internetverbinding, standaard aan: elke zes uur wordt een openbare weersverwachting opgehaald bij Open-Meteo.com (CC BY 4.0). Er gaan alleen vaste punten in Nederland en op de Noordzee mee, geen adres, token of verbruik. Uitzetten kan met `weather_forecast`.
- De bandbreedte volgt de gemeten fouten en is daardoor meestal breder. Een advies telt pas als beoordeeld als alle verwachte uren voorbij zijn; eerdere beoordelingen worden opnieuw gedaan.
## 0.5.0-beta.12
- Laadplannen vergelijken: op de tab Slim laden staan per sessie (30 en 40 kWh) direct laden, de goedkoopste uren, zonneoverschot eerst en prijs en zon samen naast elkaar, met kosten, laadblokken, zonnestroom en hoe lang vóór vertrek de auto klaar is. Zon telt alleen mee met een ingestelde terugleverwaarde (`export_value_eur_kwh`). De vergelijking rekent tot de vertrektijd zelf, zonder de marge van 60 minuten van het advies. Alleen advies, er wordt niets bediend (#148).
- Het prijsvak waarin de vertrektijd valt telt nu mee tot aan vertrek (#148).
## 0.5.0-beta.11
- Voorspelling van dagkosten stroom: onder Leren staat nu per dag hoe ver de nagerekende voorspelling van de werkelijke kosten af lag. Is het weekdagpatroon (bijvoorbeeld werkdag tegenover weekend) over minstens 14 vergelijkbare dagen minstens 5% nauwkeuriger, dan gebruikt de maandprognose dat. Gas telt niet mee en de prijsverwachting is niet veranderd. Alleen lezen (#150).
## 0.5.0-beta.10
- Uitleg waarom een laadsessie niet meetelt: onder Leren staat elke reden nu op een eigen regel met toelichting, bijvoorbeeld "plan niet of deels gevolgd. Minder dan 80% van de geladen energie viel in de geadviseerde laadblokken." Berekeningen en grenzen zijn niet veranderd. Alleen lezen (#145).
## 0.5.0-beta.9
- Voorspelde besparing naast de gemeten uitkomst: na elke vertrektijd vergelijkt de Beta wat vooraf was voorspeld met wat er is gemeten, tegenover dezelfde kWh direct laden. Bedragen verschijnen alleen als elk kwartier echt is gemeten en een eigen prijs heeft; sessies die niet meetellen staan er met reden bij. De eerste conclusie volgt na vijf vergelijkbare sessies en is nooit een bewezen besparing. Alleen lezen (#143).
- Geldigheid per soort bron: gas en stroomkosten van vandaag blijven staan als er een tijd niets verandert, de stroomprijs mag twee uur oud zijn en een stilstaande laadpaal telt als 0 W als aantoonbaar is dat hij bereikbaar is. Anders blijft het laadvermogen onbekend. Net, zon, huis en praktijk houden 30 minuten (#142).
- De standaard voor gas vandaag is `sensor.gas_vandaag`. Eigen opgeslagen app-opties veranderen niet: staat daar nog `sensor.gas_vandaag_2`, pas die dan zelf aan.
## 0.5.0-beta.8
- Optionele jaarvergelijking als Home Assistant-sensor: met de nieuwe optie `publish_year_snapshot` (standaard uit) schrijft de Beta na elke uurlijkse vergelijking een klein bestand (korte regel, percentages en uren; geen token en geen ruwe metingen) naar `/share/energiehuis_energy_agent/beta-jaarvergelijking.json`. De integratie `energiehuis_energy_agent` 0.2.0 toont dat als `sensor.energiehuis_energy_agent_jaarvergelijking`. De app krijgt daarvoor een schrijfbare share-koppeling; het productiebestand `status.json` blijft onaangeroerd. Zonder de optie verandert er niets.
## 0.5.0-beta.7
- Vergelijking met dezelfde periode vorig jaar (tabblad Prognose, elk uur ververst, alleen lezen): vandaag, week, maand en jaar tot nu voor stroomafname, teruglevering, praktijkruimte (apart) en gas, in kWh of m³ en in procenten. Alleen uren die in beide periodes bekend zijn tellen mee; onder 80% overlap staat er onvoldoende gegevens. Statistiekeenheden worden gevalideerd (kWh, m³, °C), uren bij het verzetten van de klok worden niet dubbel geteld, en sommen over niet alle uren zijn als gedeeltelijk gemarkeerd met het aantal vergeleken uren. Gascorrectie voor de buitentemperatuur alleen over exact dezelfde gekoppelde uren en alleen bij voldoende dekking en graaddagen; anders staat er expliciet dat niet gecorrigeerd is. Advieszinnen zonder automatische actie. Water is niet geïmporteerd.
## 0.5.0-beta.6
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
