# PLATFORM-08 — AI Gateway: model-, budget- en gegevensbeleid

Standaard: **geen AI, € 0**. Niets hieronder activeert een provider of betaalde API; het is beleid en ontwerp voor RC1-code (alleen `none` en `mock`).

## Beleidsbestand (per taak)
```
task: product.summary
  levels: [deterministic]            # toegestane niveaus in volgorde van voorkeur: deterministic | local | external
  model:  {local: "<model>", external: null}
  maxInputClass: intern              # hoogste gegevensklasse die dit niveau mag zien
  maxTokens: 800   timeoutSec: 30   budgetEurMonth: 0
```
Een taak zonder toegestaan niveau valt terug op `deterministic`. Modelkeuze gebeurt alleen via dit bestand (versiebeheerd, wijzigen = herbevestiging eigenaar).

## Gegevensclassificatie
`publiek` (GitHub openbaar) · `intern` (projectstatus, anonieme aantallen) · `persoonlijk` (woningmeetgegevens, gezin, kinderen, tokens). Classificatie wordt **bij de bron** gezet (connector), niet door de agent; onbekend = `persoonlijk`. **`persoonlijk` gaat nooit naar `external`** en alleen naar `local` als de taak dat expliciet toestaat. Vóór elk extern verzoek: redactie (namen, e-mail, adressen, tokenpatronen), grootte-limiet, en een egress-allowlist per provider.

## Budgetreservering (atomisch, vóór de aanroep)
Tabel `ai_budget(scope, month, limit_cents, reserved_cents, spent_cents)` in SQLite.
1. **Reserveren:** `BEGIN IMMEDIATE; UPDATE ai_budget SET reserved=reserved+:max WHERE scope=:s AND month=:m AND reserved+spent+:max<=limit; ` — alleen als precies één rij is bijgewerkt is de reservering gelukt. `:max` = worst-case kosten (max. tokens × prijs).
2. **Aanroepen** met de gereserveerde bovengrens als hard limiet (`max_tokens`).
3. **Afrekenen:** werkelijke kosten (`spent += actual; reserved -= max`); bij fout of time-out wordt de reservering vrijgegeven of, als de uitkomst onbekend is, volledig als besteed geboekt (fail-closed).
Gelijktijdige aanroepen kunnen het budget zo niet overschrijden (de enige schrijver is de gateway; SQLite serialiseert). Limieten per agent, taak en totaal; geen reservering = geen aanroep. Budget `0` (standaard) = nooit extern.

## Activatie van betaalde API's
Nooit automatisch: een externe provider vereist (1) eigenaarsakkoord per taak in het Control Center met herbevestiging, (2) een eigen secret voor de gateway, (3) een budget > 0, (4) een egress-allowlist. Elke stap is aangevinkt en gelogd. In RC1 ontbreekt providercode volledig.

## Registratie en logging
Gebruiksregistratie: tijd, agent, taak, niveau, modelnaam, tokenaantallen, kosten, reserverings-ID, uitkomst, **hash** van de prompt (voor ontdubbeling), classificatie. **Nooit** volledige prompts, antwoorden, persoonsgegevens of geheimen in logs, audit of back-up-export. Foutmeldingen van providers worden opgeschoond (bestaande `redact`). Bronteksten blijven onvertrouwde gegevens en krijgen nooit toolbevoegdheden.

## Tests (RC1)
Twee gelijktijdige reserveringen die samen het budget overschrijden → één faalt · fout na reservering geeft vrij of boekt volledig · `persoonlijk` naar `external` geweigerd · onbekende klasse = persoonlijk · taak zonder niveau → deterministisch · geen secret in log.
