# Installatie en upgrade — Energy Agent Beta 0.5.0-beta.3

Kanaal: `https://github.com/eelbrethouwer-jpg/energiehuis_card#beta-apps` (repository **Energiehuis Beta apps**, biedt uitsluitend de Beta aan; de reguliere app en `main` zijn ongewijzigd).

## Upgrade van beta.2 (aanbevolen route)
1. Instellingen → Add-ons → Add-on store → ⋮ → **Controleren op updates** (of Repositories → herladen).
2. Open **Energiehuis Energy Agent Beta** → **Bijwerken** naar 0.5.0-beta.3. Je opties en je data (adviezen, historie) blijven behouden; nieuwe opties zijn optioneel en staan op een standaardwaarde.
3. Start de app en open **Energy Agent Beta** in de zijbalk. Laat de pagina een paar minuten staan: de eerste berekening en de historie-import starten kort na het opstarten.
4. Alleen als je de oude branch-URL (`…#feature/energy-agent-beta-20261220`) nog hebt toegevoegd: verwijder die, zodat de reguliere app niet dubbel zichtbaar is.

## Nieuwe installatie
Voeg de kanaal-URL toe (Repositories), installeer de Beta, vul `ha_token` (nieuw token, bij voorkeur eigen gebruiker; zie DOCS.md), controleer `entities_json`, start.

## Wat je na de update het eerst controleert (5 minuten)
- Beheer → Gegevensbronnen / Sensorconfiguratie: zijn Cupra- en Alfen-sensoren herkend? Ontbrekende rollen kun je koppelen in `vehicle_entities_json`.
- Beheer → Diagnostiek: "Bekende toekomstige prijzen" > 0? Anders staat er waarom niet.
- Slim laden: staan 30 en 40 kWh op haalbaar, onhaalbaar of niet te beoordelen, met reden?

## Terugdraaien
Installeer de vorige versie niet handmatig terug: verwijder de Beta (Instellingen → Add-ons) of stop hem. De productie-app, HACS-kaart, automatiseringen en entiteiten zijn niet gewijzigd; de Beta schrijft alleen in haar eigen `/data`. Een eerdere versie van de data (beta.2) blijft leesbaar: nieuwe velden worden genegeerd.
