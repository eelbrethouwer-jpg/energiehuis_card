# AI-agentplatform — operationele voorbereiding, kandidaat 24-12-2026

Basis: `energiehuis_card` `main` `b514bd325a108805e77b1ad8bfed54e6de971535`. Branch: `candidate/agent-platform-ready-20261224`.
Alleen nieuwe bestanden: `agent/platform/`, `tests/platform-*.test.cjs`, `docs/platform-ready/`. Niets geactiveerd, geïnstalleerd, gemerged of gereleased.

## Wat het is
Een lokale, deterministische laag bovenop de bestaande `agent/core`. Geen AI-aanroepen, geen netwerkcode, geen planner, geen uitvoering van opdrachten.

```
bronitems → Innovation → Product → GO (eigenaar) → Engineering → [Claude Code] → Quality → [Codex] → akkoord → releasebesluit
                                    orchestrator.cjs legt elke overdracht vast (hashketen)
```
Claude Code en Codex zijn niet aangesloten: hun stap is een vastgelegde overdracht, geen aanroep. Een releasebesluit voert niets uit.

| Onderdeel | Bestand |
|---|---|
| Invoer `aio-task/1`, uitvoer `aio-result/1` | `contract.cjs` |
| Taakverwerking, status, geheugen, terugkoppeling, herstel na crash | `runtime.cjs` |
| Nieuwe agents: Innovation, Engineering, Construction, Family | `agents/` |
| Bestaande agents aangesloten: Product (rapportregels), Energy, Quality, Pitmaster (adapters) | `agents/` |
| GO gebonden aan de inhoud, met vervaltijd | `go.cjs` |
| Keten en filter voor nachtwerk | `orchestrator.cjs` |
| Projectregistratie, alle routes uit | `projects.json` |
| Cockpitcontract `aio-cockpit/1` | `cockpit.cjs` |
| Acceptatiecriteria en meting uit testuitvoer | `acceptance.json`, `maturity.cjs` |

## Zelf proberen
```bash
node --test tests/platform-*.test.cjs
```
```bash
git -C ../ai-ideeenradar show origin/data:state.json > /tmp/radar-state.json
node agent/platform/run.cjs demo /tmp/aio-demo /tmp/radar-state.json
```

## Testbewijs (eigen uitvoering, Node 22.24.0, TZ=Europe/Amsterdam)
- Basis: 931/931. Kandidaat: 961/961 (30 nieuw). Geen overgeslagen.
- `scripts/build.cjs --check` en `scripts/build-agent-app.cjs --check`: geslaagd.
- Tien beveiligingen afzonderlijk uitgeschakeld (GO, SHA, oordeel, rol, ketenintegriteit, voorrang regulier werk, privacyslot, licentiefilter, vervaltijd, taakinhoud): elk maakte minstens één test rood.
- Pitmaster-adapter gecontroleerd tegen `assessDish` van `bbq_planner_card` `main`.
- Construction Agent op het Douglas-demoproject: 8 planken en 28 zaagstukken, gelijk aan `boardPlan` van Douglas.
- Demo op de 2011 bronitems van de datatak: 5 voorstellen, 5 backlogitems, Engineering geblokkeerd zonder GO.
- In de ketentest zijn GO, Codex-review en akkoord **fictief**; alleen Quality draait echt, op een tijdelijke repository en zonder afscherming.

## Voortgang per agent
Percentages zijn geslaagde criteria gedeeld door alle criteria in `acceptance.json`. Die criteria heb ik opgesteld op basis van de voorbereidingsdocumenten; de eigenaar moet ze nog vaststellen. "Voor" is dezelfde lijst gemeten op `main`.

| Agent | Doel | Behaald in bedrijf | Criteria voor → na | Lokaal voor → na | Nog open |
|---|---:|---:|---:|---:|---|
| Quality | 4 | 0 | 38% → 63% (5/8) | 60% → 100% | Afscherming op een echte runtime bewezen (QUALITY-01); Onbeheerd gedraaid in een geaccepteerde installatie; Onafhankelijke review geslaagd |
| Engineering | 3 | 0 | 0% → 50% (3/6) | 0% → 75% | Werkorder automatisch bij de bouwer afgeleverd (starter); Eén echte opdracht van GO tot kandidaat; Onafhankelijke review geslaagd |
| Innovation | 4 | 0 | 0% → 50% (4/8) | 0% → 67% | Automatische aanvoer uit de datatak van de Ideeënradar; Gekoppeld aan knelpunten uit andere agents; Een maand meegedraaid en nut beoordeeld; Onafhankelijke review geslaagd |
| Product | 4 | 0 | 43% → 57% (4/7) | 60% → 80% | Besluiten uit de cockpit komen terug in de backlog; Wekelijks gedraaid en bruikbaar bevonden; Onafhankelijke review geslaagd |
| Energy | 3 | 0 | 43% → 57% (4/7) | 75% → 100% | Praktijkcontrole in Home Assistant; Advies een periode vergeleken met werkelijkheid; Onafhankelijke review geslaagd |
| Pitmaster | 4 | 0 | 0% → 17% (1/6) | 0% → 33% | Uitkomsten (voorspeld en werkelijk) automatisch aangeleverd; Bijsturingsadvies gebruikt het geleerde; Praktijktest met MEATER en echte bereiding; Draait tegen echte Home Assistant; Onafhankelijke review geslaagd |
| Construction | 3 | 0 | 0% → 33% (2/6) | 0% → 50% | Besluit: eigen Bouw Designer of onderdeel van Douglas; Invoer vanuit een app zonder overtikken; Eén echt project uitgevoerd en nagemeten; Onafhankelijke review geslaagd |
| Family | 3 | 0 | 0% → 57% (4/7) | 0% → 80% | Herhalende afspraken uit de Familie Planner; Toestemming en alleen-lezen koppeling met echte gegevens; Onafhankelijke review geslaagd |
| Orchestrator | 3 | 0 | 0% → 56% (5/9) | 0% → 71% | Aantoonbare identiteit van eigenaar, Codex en Quality; Aangesloten op starter en cockpit; Eén echte opdracht door de hele keten; Onafhankelijke review geslaagd |

"Behaald in bedrijf" is overal 0: niets draait in een geaccepteerde installatie.

## Niet gebouwd of niet getest
- Geen koppeling met cockpit, starter, VM's, Claude Code of Codex. Aan de cockpit en de 23:40-planning werkt een andere sessie; die heb ik niet aangeraakt.
- De bestaande kandidaat voor automatische Codex-review en Claude-herstel via de cockpit heb ik niet in de repositories gevonden. Niets dubbel gebouwd.
- Geen echte Home Assistant, MEATER, iPhone of gezinsgegevens. Windows niet getest. Geen CI-run.
- Voorstellen van de Innovation Agent rusten op trefwoorden; de relevantie is niet inhoudelijk beoordeeld.

## Bekende risico's
- `actor` in de keten is een naam, geen identiteit. Tot de cockpit inloggen afdwingt kan elk lokaal proces zich als eigenaar voordoen. **Geen echte uitvoering hierop baseren.**
- De hashketen maakt wijzigen zichtbaar, maar beschermt niet tegen iemand die alles herberekent.
- `platform/orchestrator` (branch `claude/agent-runtime-orchestrator`, 94 commits achter op `main`, niet gereviewd) blijft de wachtrij voor uitvoering. Deze keten is geen vervanging; de aansluiting moet nog worden ontworpen.
- Herstellingen van de bestaande agents op `fix/agents-herstel-2` (PR 117) zijn niet gemerged en zitten niet in deze kandidaat.

## Gecontroleerde ingebruikname
1. Codex beoordeelt deze kandidaat op de exacte SHA.
2. Eigenaar stelt `acceptance.json` vast en beslist over Bouw Designer.
3. Cockpit toont `aio-cockpit/1` alleen-lezen, met fictieve gegevens.
4. Cockpit levert GO met aantoonbare identiteit; de starter gebruikt `eligibleOrders` en haalt `regularQueued` uit zijn eigen wachtrij.
5. Eén project op `active: true`, één documentatieopdracht van GO tot draft-PR.
6. Pas daarna Quality onbeheerd, na opgelost QUALITY-01.

## Reviewopdracht voor ChatGPT/Codex
Beoordeel op de exacte HEAD-SHA. Probeer vooral: een werkorder zonder geldig GO; een oordeel op een andere commit; geheugen- of statusverlies bij gelijktijdige processen; injectie via brontitels; persoonsgegevens in audit of uitvoer; criteria die door een te zwakke test als behaald tellen. Meld per bevinding ernst, bestand en regel, reproductie en kleinste correctie, en eindig met GO, GO met opmerkingen of NO-GO.

## Concept releasenotes
Voorbereidende platformlaag voor de agents: gedeeld taakcontract, vier nieuwe agents in lokale vorm, herleidbare overdrachten met GO, projectregistratie en een cockpitcontract. Geen wijziging aan kaart of app.
