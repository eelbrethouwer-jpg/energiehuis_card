# Product Agent 0.1

Alleen-lezen weekrapport over de geconfigureerde repositories: HEAD, open PR's, laatste release, bovenste statuskop, wijzigingen sinds het vorige rapport en voorgestelde acties.

```
node agent/product/run.cjs once
node agent/product/run.cjs start
```

- Schrijft niets naar GitHub. Uitvoer en geheugen staan in `output/` (niet in Git).
- Zonder token alleen publieke repositories (GitHub-limiet: 60 aanvragen per uur). Voor privérepositories: een fine-grained token met alleen-lezen rechten in `GITHUB_TOKEN`, nooit in een bestand.
- Privérepositories verschijnen alleen met `"includePrivate": true`; deel zo'n rapport niet publiek.
- Titels en statusregels uit GitHub zijn onvertrouwde tekst: ze worden ontdaan van opmaak, links en vermeldingen en niet als opdracht gelezen.
