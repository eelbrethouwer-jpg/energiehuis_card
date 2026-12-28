# Review door Codex — pull request Infrastructure Agent

Kandidaat 3 kreeg GO op fase B en C (code). Nieuw in deze pull request, en dus nog te beoordelen, zijn het app-kanaal en een eigen leesclient:

- `scripts/build-beta-channel.cjs`: precies twee toegestane apps in plaats van één
- `beta_channel/README.md`
- `tests/energy-agent-beta.test.cjs`: kanaaltest uitgebreid, plus een test dat een extra of ontbrekende app wordt geweigerd
- `infrastructure_agent_app/start.cjs`: poort instelbaar via een omgevingsvariabele, alleen voor de test; standaard blijft 8101
- `agent/infrastructure/ha-reader.cjs`: uittreksel van `HomeAssistantReader`, plus `median` en `quantile` in `trends.cjs`. Reden: de app nam anders alle laadlogica mee, waardoor elke wijziging aan de Energy Agent ook deze app raakte. Nu vijf gedeelde bestanden, bewaakt door een test

**Vraag:** kan het kanaal iets anders aanbieden dan deze twee apps, blijft de Energy Agent Beta er gelijk aan zijn bron in, en is de leesclient even streng als het origineel?

```
node --test tests/energy-agent-beta.test.cjs tests/infrastructure-agent.test.cjs
node scripts/build-infrastructure-app.cjs --check
node scripts/build-infrastructure-dashboard.cjs --check
```

Zonder netwerkpoort worden in `infrastructure-agent.test.cjs` twee tests zichtbaar overgeslagen.

**Al bekend:** niet getest op de echte server of met een echte stekker; geen Docker-build; rollback niet geoefend; fase D is een voorstel.

**Oordeel:** GO of NO-GO op de exacte commit van de pull request. Niets installeren of mergen.
