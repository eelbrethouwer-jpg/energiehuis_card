# Release notes (concept) — Energy Agent Beta 0.5.0-beta.3
Geen release uitgevoerd; dit is een kandidaatversie voor praktijkacceptatie. Alleen lezen en adviserend; geen automatische bediening.

**Opgelost**
- Zonneplan-prijzen: "sensor actueel maar geen bekende prijzen". De prijslijst wordt nu gelezen zoals de Energiehuis-kaart dat doet (1e-7 euro, alle veldnamen, tijdzones, kwartier- en uurprijzen); bij elk probleem staat een concrete reden in Beheer.
- Laadplanning 30 en 40 kWh: onderscheid tussen **haalbaar**, **onhaalbaar** (te weinig tijd of vermogen) en **niet te beoordelen** (ontbrekende prijzen, vermogen of vertrektijd), telkens met reden; onafhankelijk van de voertuigdata.

**Nieuw**
- Cupra Born en Alfen worden automatisch herkend (standaard-id's, naam, eenheid, apparaatklasse); handmatige koppeling gaat voor; indicatieve laadbehoefte uit de auto naast de handmatige waarde (niet gebruikt zolang onbewezen).
- Historie-import uit de langetermijnstatistieken van Home Assistant (prijs per uur, maandkosten), alleen lezen en idempotent; contractwissel wordt herkend.
- Jaarbudget: € 2.400 is een gemiddelde; instelbaar voorlopig seizoensprofiel dat per maand met eigen data wordt bijgesteld; maandbudgetten vormen exact het jaarbudget; voorschotten, kosten en afwijking gescheiden; nooit groen zonder complete gegevens; advies over het termijnbedrag.
- Nieuw dashboard met vijf tabbladen (Overzicht, Slim laden, Prognose, Leren, Beheer) en vaste onderste navigatie; interactieve prijsgrafiek met laadplanning; openstaande bevindingen in de app en als JSON-export voor de cockpit.

**Bekende beperkingen**: zie OPEN-PUNTEN-BETA.md (o.a. geen wind/zon, voertuigdefinities onbewezen, R2-bevindingen zonder brontekst, echte HA/iPhone/Docker niet getest).
