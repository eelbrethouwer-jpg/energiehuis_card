# Engineering, Construction en Orchestrator — voorbereiding (doelniveau 3)

**Status: ontwerp. Geen runtime-implementatie, geen activering.** Deze agents bouwen op de bestaande gedeelde kern; er komen geen losse architecturen. HomeHub (Orchestrator) blijft **on hold**: alleen toekomstige integratie wordt voorbereid, HomeHub zelf wordt niet gewijzigd.

## Gedeeld statuscontract (voor alle agents en later HomeHub)
Uitbreiding van wat `GET /status` nu levert (`agent`, `health`, `advice` met `review`, `permissions`, `activities`):

| Veld | Inhoud |
|---|---|
| `agentId`, `version`, `commit` | wie en welke build |
| `level` | autonomieniveau uit `policy.cjs` (beoogd eindniveau staat apart in documentatie, nooit als "huidige vrijgave") |
| `health` | `healthy / degraded / failing / paused / offline` + `lastSuccess` |
| `advice[]` | voorstellen met `id`, `kind`, `version` (inhoudsvingerafdruk), `review` (`open/later/approved/rejected/expired/superseded`), `expiresAt`, `sources[]` |
| `permissions[]` | tools met effect en `allowed` |
| `missing[]` | ontbrekende gegevens (nooit als nul) |
| `release` | `{state: 'niet-gereviewd' | 'review-ready' | 'vrijgegeven', reviewedSha}` — een ontbrekende review is nooit "vrijgegeven" |

Regels: alleen GET; geen persoonsgegevens; HomeHub leest samenvattingen en stuurt goedkeuringen **door** maar voert niets uit; uitval van één agent blokkeert niets.

## Engineering Agent — Douglas Designer (doelniveau 3)
- **Architectuur:** statische PWA met opslag in de browser. Een agent op de achtergrond kan die opslag niet bereiken → **op verzoek** of bij export: de gebruiker exporteert een project (JSON/zaaglijst), de agent toetst dat lokaal.
- **Integratiecontract:** invoer = geëxporteerd project (maten, materialen, verbindingen); uitvoer = rapport `{findings[{id, severity, rule, evidence, location}], assumptions[], notChecked[]}`. Geen constructieve garantie; wat niet getoetst is staat in `notChecked`.
- **Regels (deterministisch):** maakbaarheid, zaagverlies, overspanning/doorbuiging op basis van aangenomen materiaaleigenschappen (altijd als aanname gelabeld), ontbrekende maten, dubbele onderdelen, onmogelijke verbindingen.
- **Bevoegdheden:** rapporteren; ontwerp wijzigen alleen na goedkeuring en uitgevoerd door de eigenaar in de app. Projecten en foto's blijven lokaal.
- **Tests:** vaste testontwerpen met bekende fouten (gevonden zonder valse zekerheid), grenswaarden, kapotte export, enorme projecten. KPI: gevonden fouten vóór het zagen.
- **Roadmap:** 0.1 regelcontrole → 0.2 zaagoptimalisatie.

## Construction Agent — Bouw Designer (doelniveau 3)
- **Stand:** er is geen repository of app gevonden (ROADMAP). Er wordt niets verzonnen. **Openstaande vraag:** nieuwe app of onderdeel van Douglas Designer?
- **Voorlopig ontwerp (alleen als het een onderdeel van Douglas wordt):** deelt de regelmotor van de Engineering Agent; extra regels voor bouwkundige maten, hoeveelheden/materiaallijsten en stappenplan. Dezelfde bevoegdheden en teststrategie. Constructieve en bouwregelgeving: nooit een garantie, altijd "controleer met een vakman/constructeur".
- **Geblokkeerd** tot de eigenaar de vraag beantwoordt.

## Orchestrator Agent — HomeHub (doelniveau 3, on hold)
- **Rol:** één overzicht van status, voorstellen en goedkeuringen; geen afhankelijkheid (elke agent werkt zonder).
- **Contract:** het statuscontract hierboven; nieuwe koppelingen en toegang vragen **apart akkoord**; HomeHub wordt niet aangeraakt.
- **Bevoegdheden:** tonen en beoordelingen doorsturen; geen uitvoering, geen wijziging van de draaiende omgeving zonder akkoord.
- **Tests (later):** nagebootste statusbronnen, uitval van een agent is zichtbaar en blokkeert niets, verouderde status binnen 5 minuten zichtbaar, een agent met `release.state ≠ vrijgegeven` wordt als zodanig getoond.

## Eisen voor élke volgende agent (checklist vóór bouw)
Gebruikt `core/` (scheduler, store met domeinvalidatie, lock, audit, policy, approvals, health) · eigen niveau in `policy.cjs` · statuscontract · fictieve testdata · geen betaalde AI · geen schrijfpad buiten eigen map · negatieve tests voor elk geblokkeerd effect · installatie- en terugdraaiplan · reviewgate vóór activering.
