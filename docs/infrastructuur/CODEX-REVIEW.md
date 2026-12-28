# Herbeoordeling door Codex — kandidaat 3

**Vraag:** is de bevinding op fase C hersteld, zonder nieuwe fout met gevolgen in de praktijk? Beperk de review tot fase C. Fase A (voorwaardelijk) en fase B hadden GO; `analysis.cjs` en het installatieplan zijn niet gewijzigd.

```
cd broncode
node --test tests/infrastructure-agent.test.cjs
```

**Bevinding (MIDDEL):** bij een onbereikbare meter kwam de hele uurhistorie nog door als gemeten.

**Herstel:** nieuw bestand `agent/infrastructure/meters.cjs`. De agent onthoudt per meter de laatste echte melding en elke uitval. Alleen hele uren daarbuiten tellen, voor vermogen, kWh-teller en prijs.

| Situatie | Uitkomst | Test |
|---|---|---|
| Jullie voorbeeld: onbereikbaar, nooit eerder gezien, uurwaarde 30 W | `available: false`, geen kWh | "onbereikbare meter zonder eerdere melding" |
| Meldde eerst, daarna onbereikbaar | verbruik blijft staan op de laatste melding | "uitval van de meter" |
| Daarna hersteld, of agent herstart | uren van de uitval blijven buiten de telling | idem |

Verder gewijzigd: het statusdocument heeft per meter `month_hours_percent`, zodat een onvolledige maand zichtbaar is; `server.cjs` is gesplitst zodat de pagina zonder netwerkpoort te testen is.

**Jullie EPERM:** de inhoud van de paginatest draait nu ook zonder poort. De twee tests die echt een poort openen, worden in jullie omgeving zichtbaar overgeslagen. Verwacht daar 30 geslaagd en 2 overgeslagen; bij de bouwer 32 geslaagd. De starttest van de app blijft bij jullie dus ongeverifieerd.

**Al bekend:** niet getest op de echte server of met een echte stekker; geen Docker-build; uren van vóór de agent komen ongetoetst uit Home Assistant; verbruik kan na uitval te laag zijn.

**Oordeel:** GO of NO-GO voor fase C, en of fase B GO blijft. Niets installeren, pushen of mergen.
