# AI-agentplatform — operationele voorbereiding, kandidaat 24-12-2026

Laatste stand: zie de HEAD van de branch. Basis: `energiehuis_card` `main` `b514bd325a108805e77b1ad8bfed54e6de971535`. Branch: `candidate/agent-platform-ready-20261224`.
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
- Basis `main`: 931/931 (Europe/Amsterdam). Kandidaat: 1001/1001 (Europe/Amsterdam) en 999/1001 met 2 overgeslagen (UTC), 0 mislukt.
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
Percentages zijn geslaagde criteria gedeeld door alle criteria in `acceptance.json`. Die criteria heb ik opgesteld op basis van de voorbereidingsdocumenten; de eigenaar moet ze nog vaststellen.

| Agent | Doel | Behaald in bedrijf | Criteria: main → vorige versie → nu | Lokaal nu | Nog open |
|---|---:|---:|---:|---:|---|
| Quality | 4 | 0 | 38% → 63% → 63% | 100% | Afscherming op een echte runtime bewezen (QUALITY-01); Onbeheerd gedraaid in een geaccepteerde installatie; Onafhankelijke review geslaagd |
| Engineering | 3 | 0 | 0% → 50% → 50% | 75% | Werkorder automatisch bij de bouwer afgeleverd (starter); Eén echte opdracht van GO tot kandidaat; Onafhankelijke review geslaagd |
| Innovation | 4 | 0 | 0% → 63% → 75% | 100% | Een maand meegedraaid en nut beoordeeld; Onafhankelijke review geslaagd |
| Product | 4 | 0 | 43% → 57% → 57% | 80% | Besluiten uit de cockpit komen terug in de backlog; Wekelijks gedraaid en bruikbaar bevonden; Onafhankelijke review geslaagd |
| Energy | 3 | 0 | 43% → 57% → 57% | 100% | Praktijkcontrole in Home Assistant; Advies een periode vergeleken met werkelijkheid; Onafhankelijke review geslaagd |
| Pitmaster | 4 | 0 | 0% → 50% → 50% | 100% | Praktijktest met MEATER en echte bereiding; Draait tegen echte Home Assistant; Onafhankelijke review geslaagd |
| Construction | 3 | 0 | 0% → 50% → 50% | 75% | Besluit: eigen Bouw Designer of onderdeel van Douglas; Eén echt project uitgevoerd en nagemeten; Onafhankelijke review geslaagd |
| Family | 3 | 0 | 0% → 71% → 71% | 100% | Toestemming en alleen-lezen koppeling met echte gegevens; Onafhankelijke review geslaagd |
| Orchestrator | 3 | 0 | 0% → 56% → 56% | 71% | Aantoonbare identiteit van eigenaar, Codex en Quality; Aangesloten op starter en cockpit; Eén echte opdracht door de hele keten; Onafhankelijke review geslaagd |

"Behaald in bedrijf" is overal 0: niets draait in een geaccepteerde installatie.

## Uitbreiding na de eerste review: aanvoer, leren en samenwerken
| Onderdeel | Wat het doet |
|---|---|
| `feeds.cjs` | Leest `state.json` van de Ideeënradar (verouderd of uit de toekomst wordt geweigerd), `pitmaster-state.json` en de onderdelenlijst-CSV van Douglas |
| `cycle.cjs` | Eén verbetercyclus: agents verwerken de aanvoer, knelpunten sturen de Innovation Agent, voorstellen wachten op het GO; rapport `cyclus.md` |
| Leren | Pitmaster-afwijking per gerecht, terugkerende Quality-fouten, herhaald verouderde Energy-gegevens, besluiten over de backlog |
| Uitgifte | `Chain.outbox()`: werkorders met geldig GO voor een actief project, om door de bestaande starter te laten ophalen |

```bash
node agent/platform/run.cjs cycle /tmp/aio-cyclus cyclus.json
```
`cyclus.json` is een eigen configuratiebestand; alle velden zijn optioneel, paden gelden vanaf de map van dat bestand:
`radarState`, `pitmasterState`, `energyStatus`, `familyInput`, `productEntries`, `decisions`, `qualityRun` + `expectedSha` + `qualityProject`, `registry`, `publicKeys` (`eigenaar`, `quality`, `codex`: PEM-bestanden), `revoked`.

Het startscript haalt zelf niets op en plant niets.

## Twee zelfreviews
Beide door de bouwer zelf, dus **geen onafhankelijke review**. Elk punt is eerst met een proef aangetoond.

| Ronde | Gevonden en hersteld |
|---|---|
| 1 | Keten bleef hangen na onderbreking; voorstellen verloren als de Product Agent faalde; rapport verzweeg openstaande GO's; afgewezen werk bleef klaarstaan voor de bouwer; gereserveerde namen lieten een adapter crashen; startscript laadde geen sleutels |
| 2 | Uitgesteld werk en werk van een uitgezet project bleven klaarstaan; heropenen kwam niet terug bij de eigenaar; een oud besluit opnieuw aanbieden draaide een nieuwer terug; de Product Agent wijzigde de tekst onder een lopende keten; radargegevens uit de toekomst werden aanvaard |

Vóór ronde 1 al hersteld: de Family Agent verwachtte `members`, de Familie Planner levert `member_ids`, en herhaalde afspraken deelden één signaal.

## Bruikbaar gemaakt: jouw GO en de opdracht voor Claude Code
```bash
node agent/platform/owner.cjs keys <sleutelmap>
```
```bash
node agent/platform/owner.cjs list <map> <config.json>
```
```bash
node agent/platform/owner.cjs go <map> <config.json> <id> <sleutelmap>/eigenaar-prive.pem
```
```bash
node agent/platform/owner.cjs decide <map> <config.json> <id> <afgewezen|uitgesteld|afgerond|open> <sleutelmap>/eigenaar-prive.pem
```
Na een GO maakt de volgende `cycle` de werkorder en `opdrachten/<id>.md`: een compleet document voor Claude Code. Een ingetrokken of verlopen opdracht verdwijnt weer; een verlopen GO is te vernieuwen. Wie de privésleutel kan lezen kan GO geven: bewaar hem niet waar agents of hun tests draaien.

Nieuw in `cyclus.json`: `radarRepo` (`{"repo":"https://github.com/…/ai-ideeenradar.git"}`, leest `state.json` en `meta.json` uit de tak `data`), `radarMeta` bij een lokaal bestand, `baseFromGithub: true` of `repositories`/`baseShas` voor de begin-commit, `pitmasterDishes`. Een project levert pas een opdracht op als het in jouw `registry` op `active` staat; in deze kandidaat staat alles uit.

| Agent | Nieuw |
|---|---|
| Family | Getoetst aan echte API-antwoorden (fictief gezin); weekoverzicht |
| Pitmaster | Speling voor de planning, vanaf vijf eerdere bereidingen |
| Innovation | Haalt de radar zelf op |
| Construction | Restvoorraad eerst; bruikbare resten terug in de voorraad |
| Engineering | Opdrachtdocument; onderzoek vraagt om advies in plaats van code |

Proefdraai op echte gegevens (24 december): radar van GitHub, voorstellen, een GO met een tijdelijke sleutel, opdracht voor Douglas Designer met de actuele begin-commit. Niets uitgevoerd of verstuurd.

Opnieuw twee zelfreviews; hersteld: de datum van de radar werd uit het verkeerde bestand gelezen (echte gegevens werden altijd geweigerd), verjaardagen werden stil overgeslagen, voorraad op het minimum werd niet gemeld, een verlopen GO liep vast, meerdaagse afspraken stonden op één dag. De eerste drie bleven eerder onopgemerkt doordat de testgegevens zelf bedacht waren; ze komen nu uit de echte apps.

## Niet gebouwd of niet getest
- De Family Agent is alleen met een fictief gezin getoetst.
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
Alleen nodig wanneer er weer Codex-ruimte is. Beoordeel uitsluitend `agent/platform/{trust,go,orchestrator}.cjs`: zijn de drie bevindingen op `2e7112c` dicht, en kan werk zonder geldig GO, na afwijzen of na uitstellen toch bij de bouwer komen? Eindig met GO, GO met opmerkingen of NO-GO.

## Concept releasenotes
Voorbereidende platformlaag voor de agents: gedeeld taakcontract, vier nieuwe agents in lokale vorm, herleidbare overdrachten met GO, projectregistratie en een cockpitcontract. Geen wijziging aan kaart of app.
