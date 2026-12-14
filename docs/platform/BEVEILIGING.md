# Beveiligingsmodel

Uitgangspunten: least privilege, fail-closed, geen productiecredentials bij onvertrouwde code, alles auditbaar. Een ontbrekende of onbeoordeelde controle telt nooit als veilig.

| Dreiging | Maatregel | Bewijs/gate |
|---|---|---|
| Agent breidt eigen rechten uit | `policy.cjs` vast in code; effecten `physical`, `paid`, `external_write`, `data_export` geblokkeerd; `code_execution` alleen Quality met autorisatiecheck | bestaande tests |
| Onvertrouwde code (testruns) | Worker op aparte TestLab-VM; wegwerpcontainer zonder netwerk, read-only root, niet-root, cap-drop ALL, limieten, time-out, opruiming per eigenaar | **QUALITY-01: praktijkbewijs vereist** (`docs/agents/testlab/`) |
| Secrets lekken | Secretstore buiten de repository (Docker secrets/bestanden `0600` voor de runtime-gebruiker); per agent een eigen minimaal token; nooit in logs/audit/config/AI-gebruik; redactie bestaat in `process.cjs` | tests + review |
| Externe toegang | Alleen Tailscale (identiteit + ACL: alleen eigenaarsapparaten naar Control Center-poort); geen poort-doorsturing; Control Center vraagt daarbovenop inloggen | te testen bij installatie |
| Onbevoegde bediening | Aanmelden met sterke authenticatie (passkey/wachtwoord + TOTP); rollen: eigenaar (alles) en kijker; elke schrijfactie in het auditlog met gebruiker | acceptatie |
| Replay/dubbele uitvoering | Goedkeuring bevat inhoudsversie; vervangen/verlopen voorstel geeft nooit een geldige goedkeuring (ENERGY-09) | bestaande tests |
| Dubbele uitvoering van dezelfde agent | single-writer-regel (§ MIGRATIE) | acceptatie |
| Prompt-injectie via bronnen | Bronteksten onvertrouwd, opgeschoond, nooit instructie; AI Gateway classificeert invoer | bestaande + nieuwe fixtures |
| Persoonsgegevens | Family/kinderen: nooit extern, niet in Git/logs; AI-niveau 2 uitgesloten voor `persoonlijk` | acceptatie |
| Supply chain | Images op digest; lockfiles; geen runtime-`npm install`; updates handmatig na review | installatieplan |
| Gegevensverlies | Dagelijkse back-up van datamap + VM-snapshot vóór wijziging; herstel getest | acceptatie |
| Compromittering Platform-VM | HA-token alleen-lezen-bedoeld (HA kent geen read-only token: gebruik aparte gebruiker zonder beheerdersrechten); geen route van TestLab terug | bekend restrisico |

Bekende beperking: een HA-token is niet technisch read-only; bescherming steunt op policy in de code en op een minimaal account.
