# Openstaande architectuurbesluiten (voor de eigenaar)
| # | Besluit | Aanbeveling |
|---|---|---|
| B1 | Hosting: Ubuntu Server LTS in VMware + Docker Compose | Ja |
| B2 | Opslag platform: SQLite (platformdata) + bestaande JSON per agent, later migreren | Ja |
| B3 | Nieuwe repository `agent-platform` of binnen `energiehuis_card` | Nieuwe repository |
| B4 | Volgorde: Pitmaster vóór Energy (kerst) | Ja, indien kerstgebruik gewenst |
| B5 | Control Center: server-gerenderde PWA zonder zwaar framework | Ja |
| B6 | Authenticatie: passkey/wachtwoord + TOTP achter Tailscale | Ja |
| B7 | Secretstore: bestanden `0600`/Docker secrets (geen extern kluisproduct) | Ja |
| B8 | Back-uplocatie buiten de ASUS-schijf (NAS/externe schijf/versleutelde cloud: persoonlijke data → versleuteld) | Eigenaar kiest |
| B9 | Lokale AI: pas na hardwaremeting en een concreet gebruiksdoel | Uitstellen |
| B10 | Externe AI-provider: standaard uit; per taak apart akkoord | Uitgeschakeld houden |
| B11 | Energy: HA-app blijft dunne verpakking en terugval | Ja |
| B12 | Rol Windows-host: alleen VMware; geen agents op de host | Ja |
| B13 | Tijdsbestek en locatie TestLab-VM (zelfde ASUS of aparte machine) | Aparte machine heeft de sterkste isolatie; zelfde host acceptabel met aparte VM |
Open punten buiten bereik van deze sessie: repositories `ai-ideeenradar`, Familie Planner, HomeHub en de werkelijke hardware van de ASUS-server zijn niet ingezien.
