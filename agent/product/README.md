# Product Agent 0.1.1

Alleen-lezen weekrapport over de geconfigureerde repositories: HEAD, open PR's, laatste release, bovenste statuskop, wijzigingen sinds het vorige rapport en voorgestelde acties.

```
node agent/product/run.cjs once
node agent/product/run.cjs start
```

- Schrijft niets naar GitHub. Uitvoer en geheugen staan in `output/` (niet in Git).
- Zonder token alleen publieke repositories (GitHub-limiet: 60 aanvragen per uur). Voor privérepositories: een fine-grained token met alleen-lezen rechten in `GITHUB_TOKEN`, nooit in een bestand.
- Privérepositories (en repositories met onbekende zichtbaarheid) worden zonder `"includePrivate": true` na de eerste aanvraag niet verder gelezen, niet opgeslagen en niet bij naam genoemd. Deel een rapport met privégegevens niet publiek.
- Werd een repository later privé, dan blijft eerder opgeslagen informatie ongebruikt staan tot je `run.cjs purge-private` draait; oude rapportbestanden verwijder je zelf.
- Open PR's worden per pagina gelezen (maximaal 1000); een onvolledige lijst wordt zo gemeld en levert nooit "gesloten" op.
- Bij storing: twee herhalingen, daarna wachttijd oplopend tot 24 uur; bij een GitHub-limiet wordt tot de hersteltijd niets opgevraagd. Laatst geslaagde gegevens staan als "Verouderd" in het rapport.
- Titels en statusregels uit GitHub zijn onvertrouwde tekst: ze worden ontdaan van opmaak, links, vermeldingen en onzichtbare tekens en tussen «» gezet. Dat voorkomt geen prompt-injectie: ken er nooit bevoegdheden aan toe.
