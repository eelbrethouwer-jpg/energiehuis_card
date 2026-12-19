# Energiehuis v1.46.0 — Energy Agent in de kaart

- Agent-tab leest de lokale HA-sensor voor status, vermogens, kosten en adviezen.
- App 0.3.0 kan optioneel een beperkte momentopname publiceren.
- Installeer de aparte HA-integratie volgens custom_components/energiehuis_energy_agent/README.md.
- Geen apparaatbediening. Geen token in de kaart.

## Teststatus en risico
HACS-build en nieuwe koppelingstests geslaagd. Eén bestaande isolatietest
kon in de ontwikkelomgeving niet slagen door geblokkeerde netwerkinspectie.
Echte HA- en iPhone-validatie staan open. De app krijgt schrijftoegang tot
/share. De koppeling is standaard uit.
