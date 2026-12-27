# Opdracht voor onafhankelijke review (Codex)

**Kandidaat:** Infrastructure Agent 0.1.0-beta.1, HA-dashboard en installatieplan. Basis `78cb21b`. Lokaal; niet gepusht, niet geïnstalleerd. Bouwer: Claude Code. De eigen tests van de bouwer zijn geen onafhankelijk oordeel.

**Uitvoeren:** `git checkout 78cb21b`, `git apply infrastructure-agent.patch`, daarna:
```
node --test tests/infrastructure-agent.test.cjs
node --test tests/*.test.cjs
node scripts/build-infrastructure-app.cjs --check
node scripts/build-infrastructure-dashboard.cjs --check
```

**Beoordeel op gevolgen in de praktijk, met een reproduceerbaar voorbeeld per bevinding:**
1. Kan de agent iets wijzigen in Proxmox of Home Assistant, of zijn token lekken (log, bestand, pagina, statusdocument)?
2. Kan een verouderde, ontbrekende of foutieve meting als "in orde" of als nul verschijnen?
3. Kan het oordeel over capaciteit gevaarlijk gunstig zijn? Let op VM 101 en 105 samen, en op het avondvenster.
4. Is een voorbereid voorstel schadelijk als Eelco het letterlijk uitvoert?
5. Blijven gemeten en geschat verbruik overal gescheiden?
6. Klopt het installatieplan: rol, token, geen knoppen, rollback per fase?
7. Zijn bestaande Energy-apps, kaart, Collector en Orchestrator ongemoeid?

**Al bekend, niet opnieuw melden:** niet getest op de echte server; geen Docker-build; `build-beta-channel.cjs` laat één app toe; doorsturen naar de cockpit is een voorstel; de integratie gebruikt een HA-functie die in 2027.12 vervalt.

**Oordeel:** apart GO of NO-GO voor fase A, B, C en D, met BLOCKER/HOOG/MIDDEL/LAAG. Niets installeren, pushen of mergen.
