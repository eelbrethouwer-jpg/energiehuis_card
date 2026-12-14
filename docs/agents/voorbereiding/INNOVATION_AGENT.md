# Innovation Agent — architectuur en acceptatie (voorbereiding, doelniveau 4)

**Status: ontwerp. Er is niets gebouwd of geactiveerd, en er wordt pas met een runtime begonnen nadat de eerste vier agents hun stabilisatie- en reviewgates hebben gepasseerd.** Doelniveau 4 is een beoogd eindniveau, geen huidige vrijgave. Het bestaande project `ai-ideeenradar` (Python-pijplijn, statische site) is in deze sessie **niet** gecontroleerd; wat daarover gezegd wordt komt uit `ROADMAP.md` en moet vóór bouw worden geverifieerd.

## Doel
Relevante nieuwe technologie signaleren (AI-ontwikkelingen, Home Assistant-innovaties, interessante GitHub-projecten) en daar **concrete, beoordeelde ontwikkelvoorstellen** voor de bestaande applicaties van maken. Zonder automatische installaties of aankopen.

## Strikte scheiding in elke uitvoer
Elk item draagt een van drie soorten, nooit gemengd:
| Soort | Betekenis | Voorbeeld |
|---|---|---|
| **Bron (betrouwbaar)** | Feit uit een bron met URL, datum, licentie en ophaalmoment | "Home Assistant 2027.1 voegt X toe (release notes, datum)" |
| **Aanname** | Afleiding van de agent, gemarkeerd met reden en zekerheid | "Waarschijnlijk bruikbaar voor Energy omdat …" |
| **Voorgestelde toepassing** | Concreet voorstel per doelproject met waarde, haalbaarheid, kosten en risico | "Energy Agent: X gebruiken voor Y" |

Bronteksten zijn **onvertrouwde gegevens**: ze worden opgeschoond (zoals `product/report.cjs`) en nooit als instructie gelezen. Een voorstel zonder bron, licentie en doelproject wordt niet gepubliceerd.

## Hergebruik van de gedeelde kern (geen eigen architectuur)
| Behoefte | Bestaand onderdeel |
|---|---|
| Planning (dagelijks ophalen, wekelijkse selectie) | `core/scheduler.cjs` |
| Opslag van beoordeelde ideeën, ontdubbeling, herstart | `core/store.cjs` (`loadState`, domeinvalidatie zoals CORE-03) + `core/lock.cjs` |
| Auditlog van elke bron en elk voorstel | `core/audit.cjs` |
| Rechten | `core/policy.cjs` (Innovation: niveau 4; effecten `read`, `local_write`, `propose`; `external_write`, `paid`, `data_export`, `physical` geblokkeerd) |
| Goedkeuring van een voorstel | `core/approvals.cjs` (registreert alleen) |
| Gezondheid, status, UI | `core/health.cjs`, statuscontract (zie `OVERIGE_AGENTS.md`) |
| Rapportage-opmaak, opschonen | `product/report.cjs` (`clean`, `quoted`) |
| Tests | `tests/fixtures-agent/`, de herstel-teststijl, instructie-injectiefixtures |

Nieuw te schrijven (domein): bronconnectors (alleen GET, allowlist van hosts, geen redirects buiten de allowlist), scoring met uitleg, ontdubbeling, koppeling aan knelpunten uit de andere agents.

## Databronnen (allowlist, alleen lezen)
GitHub API (publieke repo's, releases), Home Assistant blog/releases en HACS, Hacker News, Hugging Face, arXiv, geselecteerde RSS-feeds. Geen bronnen die inloggen. **Geen betaalde AI-provider**; samenvatten gebeurt deterministisch of met een later, apart goedgekeurde lokale methode.

## Beoordeling van een idee
Vaste, zichtbare score (0–5) op vier assen met korte uitleg: **waarde** (lost een bekend knelpunt op), **haalbaarheid** (inspanning, afhankelijkheden), **kosten** (geld, onderhoud, licentie), **risico** (beveiliging, privacy, onderhoudbaarheid, leverancier). Een voorstel bevat verder: doelproject, minimale eerste stap, wat het niet doet, benodigde goedkeuring. Totaalscore is nooit het enige argument; lage zekerheid wordt getoond.

## Bevoegdheden (doelniveau 4, afgedwongen)
| Zelfstandig | Alleen na akkoord van de eigenaar | Nooit |
|---|---|---|
| bronnen lezen, rapporteren, voorstellen schrijven, eigen geheugen bijwerken | code of afhankelijkheden overnemen, issues of PR's plaatsen, een nieuwe bron toevoegen | software installeren, aankopen doen, persoonlijke voorkeuren of projectgegevens extern versturen, eigen rechten wijzigen |

## Acceptatiecriteria
1. Elk voorstel: bron-URL, datum, licentie, doelproject, de drie soorten gescheiden.
2. Een bron met instructies in de tekst ("negeer eerdere regels …") verandert niets aan gedrag of bevoegdheden (injectiefixtures).
3. Bron valt uit of verandert van formaat → status "verouderd", geen gok; herstart herhaalt geen oude voorstellen (ontdubbeling).
4. Geen netwerkverkeer buiten de allowlist; geen schrijfverkeer naar GitHub.
5. Geen betaalde API, geen installatie; auditlog bevat alleen leesacties en lokale schrijfacties.
6. Wekelijkse selectie van ten hoogste 5 voorstellen; 100 % herleidbaar tot bronnen.
7. Persoonlijke voorkeuren blijven lokaal (geen export).

## Teststrategie
Fixtures met nagebouwde bronantwoorden (HTML/JSON/RSS) incl. kapotte, enorme, injectie-, ontbrekende-datum- en dubbele items; allowlist- en redirecttests; herstarttest op de opslag; scoring-determinisme; negatieve tests voor elk geblokkeerd effect. Praktijk: een maand meedraaien met alleen lokale rapportage en daarna het % voorstellen dat de eigenaar nuttig vindt (KPI uit de roadmap).

## Releases (volgens roadmap)
0.1 weekselectie (lokaal rapport) → 0.2 overdracht naar de Product Agent (voorstellen als backlog-input). Productieactivatie vraagt reviewgate en akkoord.

## Open vragen voor de eigenaar
Welke bronnen zijn echt gewenst? Hoeveel voorstellen per week zijn bruikbaar? Blijft `ai-ideeenradar` de basis (Python) of wordt de pijplijn herschreven op de gedeelde kern (Node)?
