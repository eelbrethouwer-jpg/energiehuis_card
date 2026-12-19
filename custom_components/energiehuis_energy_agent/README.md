# Lokale kaartkoppeling
Installeer deze map als `custom_components/energiehuis_energy_agent` in de
Home Assistant-configuratiemap en herstart Home Assistant. Voeg daarna via
Instellingen → Apparaten en diensten → Integratie toevoegen de integratie
Energiehuis Energy Agent toe.

Werk de Energy Agent-app bij naar 0.3.0 en zet `publish_card_snapshot` aan.
Deze optie schrijft een beperkte momentopname naar
`/share/energiehuis_energy_agent/status.json`. De app krijgt hiervoor
schrijftoegang tot de gedeelde map. De integratie leest uitsluitend het
vaste bestand. De kaart gebruikt de HA-sensor
`sensor.energiehuis_energy_agent` via de ingelogde HA-sessie. Bij een
hernoemde sensor kan de kaartoptie `agent_entity` worden ingesteld.

De momentopname is zichtbaar voor lokale apps met toegang tot /share en via
de HA-sensor voor gebruikers met leesrechten. Er worden geen tokens
geëxporteerd. De recorder bewaart het snapshot-attribuut niet. Deze
voorlopige koppeling is nog niet op een echte HA-host gevalideerd.

Terugdraaien kan door de optie uit te zetten en de integratie te verwijderen.
Verwijder desgewenst daarna het lokale status.json-bestand.
