# Koppeling met de AI Agent Cockpit — voorstel

Voor ChatGPT (Sites). Er is niets aan de cockpit, Collector of starter gewijzigd.

## Uitgangspunt

De bestaande telemetrie (schema 2) is gesloten: precies vier bronnen, en van Proxmox alleen aan/uit. CPU, geheugen of advies past daar niet in en zou worden geweigerd. Schema 2 blijft daarom **ongewijzigd**. De infrastructuurgegevens krijgen een eigen, even streng contract: `infra-status/1`.

## Contract

Bron en controle: `agent/infrastructure/contract.cjs` (`validateStatus` geeft een lijst fouten; leeg is geldig). Het bestand heeft geen afhankelijkheden en kan ongewijzigd in Sites worden gebruikt. Voorbeeld: `infra-status-voorbeeld.json` (verzonnen metingen).

| Gevraagd | Veld |
|---|---|
| Actuele status | `verdict`, `line`, `facts`, `vms` |
| Capaciteitswaarschuwing, storingsmelding | `advice` met `critical` of `warning` |
| Optimalisatievoorstel | `advice` met `tip` |
| Controle vóór 23:40 | `capacity.evening` |
| Stroom | `energy.measured` en `energy.estimated`, altijd apart |
| Beschikbaarheid ontwikkelagents | bestaande bron `agents`; `vms` toont alleen of hun VM draait |

Het document bevat geen adressen, tokens, entiteit-ID's of opdrachtregels. De stappen van een voorstel (`qm …`) staan alleen op de pagina van de agent in huis.

## Route

1. De agent schrijft het document; HA toont het als `sensor.infrastructure_agent`.
2. Een klein extra onderdeel op VM 103 leest die ene sensor met een eigen niet-beheerderstoken en stuurt het door. Het gebruikt de bestaande verzending van de Collector (`transport.cjs`), zodat aanmelden en herhalen niet opnieuw worden bedacht.
3. Sites krijgt één nieuw adres, `POST/GET /api/infra-status`: zelfde sleutelcontrole als `/api/telemetry`, `validateStatus`, hooguit 16 kB, alleen een nieuwere `as_of` accepteren, laatste document plus één per dag voor 90 dagen bewaren.
4. Ouder dan 20 minuten = "verouderd", nooit groen.

Onderdeel 2 is niet gebouwd: zonder ontvanger in Sites is het niet te testen. Vooraf te controleren: mag VM 103 bij VM 100 op poort 8123? Is daarvoor een firewallwijziging nodig, dan is dat een apart akkoord.

## Weergave

- **Live status:** kaart "Server" met oordeel, vrij geheugen, laatste back-up en stand van.
- **Naast de avondopdracht:** "Bouwen: ja · Review: krap", met reden. Alleen tonen. De starter en de volgorde van 23:40 veranderen niet: een krappe thuisserver mag cloudbouw niet tegenhouden.
- **Voorstellen:** bij een advies de knop "Zet op de roadmap". Die maakt met de bestaande `/api/state`-route een idee aan; Eelco beslist daarna via de bestaande GO. Geen automatische ideeën en geen tweede beslisroute. Gebruik `advice.id` om dubbelen te voorkomen.
- **Uitvoering:** blijft handwerk. Een akkoord in de cockpit start geen opdracht op Proxmox.
- "Infrastructure Agent" hoort pas in de lijst `teleAgents` als hij draait.

## Acceptatie

Ongeldig, te groot, ouder of niet-ondertekend document wordt geweigerd · verouderd is zichtbaar anders · bestaande telemetrie en haar tests ongewijzigd · geen infrastructuurgegevens zonder aanmelding zichtbaar.
