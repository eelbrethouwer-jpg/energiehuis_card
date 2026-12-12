# Energiehuis v1.43.0 — Energy Agent basis

Deze release voegt een zelfstandige, lokale **alleen lezende** Energy Agent runtime toe. De HACS-kaart toont dezelfde schermen als v1.42.0; alleen het versielabel is bijgewerkt. De agent is broncode onder `agent/` en moet apart als Node-proces worden gestart. Een HACS-update installeert of start dit proces niet.

## Nieuw

- 15-minutenanalyse en controle op wijzigingen in relevante Home Assistant-sensoren.
- Persistent lokaal geheugen voor status, observaties, beslissingen en goedkeuringen.
- Detectie van ontbrekende/verouderde sensoren, dure netafname en mogelijke onbenutte zonnestroom.
- Indicatieve maandkostenraming wanneer stroom- en gasmaandbedragen beschikbaar zijn.
- Optionele simulatie van vijf laadstrategieën op expliciet aangeleverde prijs- en vermogensslots.
- Geen HA-servicecalls of apparaataansturing. Externe AI en deviceControl worden geweigerd.

## Test en beperking

Node-regressies in UTC en Europe/Amsterdam, mock-HA-integratietest zonder dashboard en bundelcontrole zijn lokaal geslaagd. TestLab was niet actief; echte HA, iPhone, tablet en desktop zijn nog niet praktisch getest. De kaart bevat nog geen Agent-interface. Geen gemeten besparing of voorspelnauwkeurigheid kan worden geclaimd. Alle laadbesparingen zijn simulatie.

Startinstructies: [`agent/README.md`](agent/README.md).
