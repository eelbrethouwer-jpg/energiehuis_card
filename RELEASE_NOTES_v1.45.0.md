# Energiehuis v1.45.0 — Energy Agent op iPhone voorbereiden

De Energy Agent kan nu als afzonderlijke Home Assistant-app draaien. De app heeft een eigen statuspagina die via Home Assistant Ingress op iPhone, tablet en desktop geopend kan worden. De bestaande kaart-tab legt uit waarom de lokale Windows-agent op een telefoon niet bereikbaar is.

## Verbeteringen

- De app toont status, heartbeat, stroomkosten, adviezen, activiteiten en gesimuleerde besparingskansen. Een aangetoonde besparing blijft onbekend zonder gemeten uitkomst.
- De app draait zelfstandig, ook wanneer het dashboard gesloten is. Zijn statusserver heeft geen gepubliceerde netwerkpoort en accepteert alleen de Home Assistant Ingress-gateway.
- De agent probeert tijdelijke Home Assistant-netwerkfouten en HTTP 502/503/504 één keer opnieuw. Een ongeldige token (401) wordt direct gemeld. Herhaalde waarschuwingen worden begrensd.
- Ontbrekende optionele sensoren leveren geen verzonnen nulwaarden op.

## Installatie

Werk de HACS-kaart bij voor de nieuwe uitleg in de Agent-tab. Installeer de Home Assistant-app afzonderlijk volgens [`energy_agent_app/DOCS.md`](energy_agent_app/DOCS.md) als je Home Assistant OS of Supervised gebruikt. Vul het toegangstoken uitsluitend in de privé-appopties in. Open daarna **Energy Agent** via de Home Assistant-zijbalk op je iPhone. Een HACS-update installeert of start de app niet.

## Grenzen

- De Home Assistant-app is **experimenteel** totdat installatie en Ingress op de echte omgeving en fysieke iPhone zijn bevestigd. Een Docker-build en TestLab-test waren in de ontwikkelomgeving niet beschikbaar.
- De kaart-tab zelf gebruikt nog de lokale Windows-statusroute en toont op iPhone terecht ‘Niet bereikbaar’. Gebruik de aparte app-pagina.
- De app leest alleen `GET /api/states`. Zij kan de auto niet starten, stoppen of anders bedienen en doet geen Home Assistant-servicecalls of externe AI-aanroepen.
- Er wordt geen gerealiseerde besparing geclaimd op basis van een advies of simulatie.
