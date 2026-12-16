# app-hosting — herstel HomeHub en Familie planner op VM 103 (voorbereiding)
Begin bij `docs/MIGRATIEVOORSTEL_APPHOSTING.md`. Alle scripts zijn dry-run tenzij `--uitvoeren`; ze overschrijven nooit bestaande gegevens en starten geen applicatie.
`rehearsal/rehearsal.sh` herhaalt de hele migratie met gesimuleerde gegevens in een tijdelijke map (log: `docs/REPETITIE-LOG-2026-12-16.txt`).
Controle: `node ../tests/check-apphosting.cjs` · `node ../tests/check-scripts.cjs`
