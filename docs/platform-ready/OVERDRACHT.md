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
| GO ondertekend door de eigenaar, gebonden aan de inhoud, met vervaltijd | `go.cjs` |
| Ed25519-handtekeningen per rol (eigenaar, Quality, Codex) | `trust.cjs`, `attest.cjs` |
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

## Testbewijs (eigen uitvoering, Node 22.24.0)
- Basis `main`: 931/931 (Europe/Amsterdam). Kandidaat: 968/968 (Europe/Amsterdam) en 966/968 met 2 overgeslagen (UTC), 0 mislukt.
- `scripts/build.cjs --check` en `scripts/build-agent-app.cjs --check`: geslaagd.
- Beveiligingen afzonderlijk uitgeschakeld (GO, rol, handtekening, intrekken, codering, eigen sleutel per rol, keten- en SHA-binding, testresultaten, verplichte testcommando's, registratie, nacontrole, geldigheidsduur, exacte testnaam): elk maakte minstens één test rood.
- Pitmaster-adapter gecontroleerd tegen `assessDish` van `bbq_planner_card` `main`; Construction Agent gaf op het Douglas-demoproject 8 planken en 28 zaagstukken, gelijk aan `boardPlan`.
- Demo op de 2011 bronitems van de datatak: 5 voorstellen, 5 backlogitems, Engineering geblokkeerd zonder GO.
- In de ketentest zijn de sleutels wegwerpsleutels en zijn GO, Codex-review en akkoord **fictief**; alleen Quality draait echt, op een tijdelijke repository en zonder afscherming.

## Herstel na de review van `2e7112c` (NO-GO)
| Bevinding | Herstel | Test |
|---|---|---|
| Hoog: GO vervalsbaar | GO vereist een Ed25519-handtekening van de eigenaar. Sleutels komen uit de configuratie van het platform, niet uit taakinvoer. Zonder sleutel wordt elke werkorder geweigerd. | `engineering: zelfgemaakt, aangepast of ingetrokken GO…`, `engineering: zonder ingestelde sleutel…` |
| Hoog: oordeel zonder bewijs | Quality- en Codex-oordeel ondertekend en gebonden aan keten en SHA. De keten herberekent het Quality-oordeel uit de resultaten en eist elk testcommando uit de registratie. | `keten: oordeel zonder ondertekend testbewijs…` |
| Hoog: testnaam-prefix | Criteria verwijzen naar de exacte testnaam, alleen op het hoogste niveau. | `meting: een andere test met hetzelfde begin…` |

Zelf gevonden en meehersteld:
- Akkoord en releasebesluit geloofden ook alleen een naam; die vragen nu een handtekening van de eigenaar.
- Een werkorder kon zelf een testcommando of repository opgeven; die moeten nu gelijk zijn aan de registratie.
- Een ingetrokken GO was opnieuw bruikbaar door de handtekening anders te coderen; alleen de standaardschrijfwijze telt nu.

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
- De handtekeningen bewijzen wie de privésleutel heeft, niet wie dat is. Zolang niets de sleutels beheert, is er geen geldig GO mogelijk. Waar ze staan en hoe inloggen de sleutel van de eigenaar vrijgeeft, moet bij de cockpit worden ontworpen. **Draaien cockpit, Quality en agents onder hetzelfde account, dan is de scheiding schijn.**
- Wie de platformconfiguratie, `projects.json` of de code kan wijzigen, kan alle controles omzeilen.
- De stappen idee, backlog, werkorder en gebouwd zijn niet ondertekend. De werkorder wordt wel aan GO en registratie getoetst, de bouw pas door het Quality-oordeel.
- Een GO is niet eenmalig: binnen de geldigheid kan het voor meer dan één keten worden gebruikt. De wachtrij die uitvoert moet het éénmaal claimen.
- Een nieuwe keten, of een verwijderd ketenbestand, wordt niet door de handtekeningen gezien.
- Taakuitvoer staat leesbaar in `platform-state.json`; dat moet opnieuw worden beoordeeld voordat echte persoonsgegevens worden toegestaan.
- `platform/orchestrator` (branch `claude/agent-runtime-orchestrator`, 94 commits achter op `main`, niet gereviewd) blijft de wachtrij voor uitvoering. Deze keten is geen vervanging; de aansluiting moet nog worden ontworpen.
- Herstellingen van de bestaande agents op `fix/agents-herstel-2` (PR 117) zijn niet gemerged en zitten niet in deze kandidaat.

## Gecontroleerde ingebruikname
1. Codex beoordeelt deze kandidaat op de exacte SHA.
2. Eigenaar stelt `acceptance.json` vast en beslist over Bouw Designer.
3. Cockpit toont `aio-cockpit/1` alleen-lezen, met fictieve gegevens.
4. Cockpit beheert de privésleutel van de eigenaar achter een echte aanmelding en levert ondertekende GO's; de starter gebruikt `eligibleOrders` en haalt `regularQueued` uit zijn eigen wachtrij.
5. Eén project op `active: true`, één documentatieopdracht van GO tot draft-PR.
6. Pas daarna Quality onbeheerd, na opgelost QUALITY-01.

## Reviewopdracht (klein, om verbruik te sparen)
Alleen nodig wanneer er weer Codex-ruimte is. Beoordeel uitsluitend het verschil `2e7112c..HEAD` in `agent/platform/{trust,attest,go,orchestrator,maturity}.cjs` en `agents/engineering.cjs`: zijn de drie bevindingen dicht en is er een nieuwe omweg? Eindig met GO, GO met opmerkingen of NO-GO.

## Concept releasenotes
Voorbereidende platformlaag voor de agents: gedeeld taakcontract, vier nieuwe agents in lokale vorm, herleidbare overdrachten met GO, projectregistratie en een cockpitcontract. Geen wijziging aan kaart of app.
