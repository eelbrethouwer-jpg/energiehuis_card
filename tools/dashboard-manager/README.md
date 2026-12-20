# Dashboard-beheerder (prototype)
Begrensde lokale adapter voor het dashboard **AI Dashboard Beta**. Geen afhankelijkheden (Node 22). Zie `docs/ai-dashboard-management/ARCHITECTUUR.md`.

```
node tools/dashboard-manager/cli.cjs --config manager.config.json list-dashboards
node tools/dashboard-manager/cli.cjs --config … export andere-pagina          # alleen lezen (alle dashboards)
node tools/dashboard-manager/cli.cjs --config … validate voorstel.json        # voorstel staat in proposalsDir
node tools/dashboard-manager/cli.cjs --config … diff ai-dashboard-beta voorstel.json
node tools/dashboard-manager/cli.cjs --config … apply ai-dashboard-beta voorstel.json --approve=<sha256 uit validate>   # alleen als applyEnabled=true
node tools/dashboard-manager/cli.cjs --config … rollback ai-dashboard-beta 20261220T100000Z-0123456789ab
node tools/dashboard-manager/cli.cjs --config … command '{"schema":"aio-dashboard-command/1","action":"status"}'
```
`applyEnabled` staat standaard **uit** (dry-run: alles behalve schrijven werkt). Het token staat in een bestand buiten Git (modus 0600) en wordt nooit geprint of gelogd.
