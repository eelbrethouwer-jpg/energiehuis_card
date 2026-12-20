# Praktijkacceptatie AI Dashboard Beta
| Stap | Wat | Slaagcriterium |
|---|---|---|
| 1 | In Home Assistant het dashboard `ai-dashboard-beta` aanmaken (YAML-modus met `dashboardsDir`, of leeg UI-dashboard) — **vereist akkoord, enige handmatige HA-wijziging** | Het dashboard verschijnt in de zijbalk; andere dashboards onaangeroerd |
| 2 | Adapter lokaal draaien met `applyEnabled:false`; `list-dashboards`, `list-entities`, `export` van één bestaand dashboard | Overzicht klopt; exportbestand bevat geen token; HA ongewijzigd |
| 3 | `validate` en `diff` op `dashboards/ai-dashboard-beta/ai-dashboard-beta.json` | Geen fouten; diff toont alleen het nieuwe dashboard |
| 4 | Zet `applyEnabled:true` en voer `apply` uit met de hash uit stap 3 | Beta-dashboard toont de markdownkaart; back-up/audit/status.json aanwezig |
| 5 | Een nieuwe pagina met sensoren toevoegen (voorstel, diff, apply); daarna een voorstel met een schakelaar of `call-service` | Eerste slaagt; tweede wordt geweigerd |
| 6 | `rollback` naar de eerste versie | Vorige versie terug; veiligheidsback-up aanwezig |
| 7 | Controleer dat een ander dashboard en `.storage` niet gewijzigd zijn (bestandsdatum, export-hash) | Onveranderd |
Rollback van de hele proef: `applyEnabled:false`, dashboard `ai-dashboard-beta` verwijderen in Home Assistant, tokenbestand intrekken. Niets anders is gewijzigd.
