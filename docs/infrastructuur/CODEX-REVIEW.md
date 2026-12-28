# Herbeoordeling door Codex — kandidaat 2

**Vraag:** zijn de twee bevindingen op kandidaat 1 hersteld, zonder nieuwe fout met gevolgen in de praktijk? Beperk de review tot fase B en C. Fase A hield een voorwaardelijk GO; de integratie, het dashboard-ontwerp en het token zijn niet gewijzigd. Fase D is een voorstel en staat niet ter beoordeling.

**Los te draaien vanuit deze zip** (Node 22, geen installatie nodig):
```
cd broncode
node --test tests/infrastructure-agent.test.cjs
```

| Bevinding | Herstel | Test |
|---|---|---|
| HOOG: avondreview te gunstig | `capacityCheck` in `analysis.cjs`: review altijd bovenop de krapste stand; `yes` alleen als alle draaiende VM's samen ook op hun maximum passen | "avondreview: telt de review altijd bij…" bevat jullie situatie (84 %, 108 %): nu `no` |
| MIDDEL: oude energiemeting als actueel | `refresh` in `agent.cjs`: vermogen, prijs en teller met tijdcontrole; uren na de laatste melding vervallen | "verouderde meter of prijs is nooit nu" |

**Zelf gevonden in dezelfde soort, ook hersteld:**
- dezelfde te gunstige uitkomst bij "review nu" en "extra VM nu"
- een VM met onbekende status telde niet mee in het uitgedeelde geheugen
- het advies om VM 101 kleiner te maken hield geen ruimte vrij voor een volledige review
- het aandeel van het AI-platform kon een verouderde processormeting gebruiken
- het dashboard bleef bij een verouderd oordeel de laatste "ja" tonen

**Al bekend:** niet getest op de echte server; geen Docker-build; `build-beta-channel.cjs` laat één app toe; de integratie gebruikt een HA-functie die in 2027.12 vervalt; de capaciteitsuitkomst kan te streng zijn.

**Oordeel:** GO of NO-GO voor fase B en voor fase C, met reproduceerbaar voorbeeld per bevinding. Niets installeren, pushen of mergen.
