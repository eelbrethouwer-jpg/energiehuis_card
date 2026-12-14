# PLATFORM-04 — Authenticatie van het Agent Control Center

Principe: bestaande, beproefde standaarden; **geen zelfbedachte cryptografie**.

| Onderdeel | Keuze |
|---|---|
| Netwerkgrens | Alleen bereikbaar via Tailscale (tailnet-ACL: alleen eigenaarsapparaten naar de Control Center-poort); geen poort naar internet. Tailscale vervangt **geen** inlog. |
| Inloggen | **Passkeys (WebAuthn, discoverable credentials)** met gebruikersverificatie vereist (Face ID/Touch ID op de iPhone, Windows Hello/sleutel op desktop). Geen wachtwoord als standaard. Bibliotheek: een onderhouden WebAuthn-serverbibliotheek (bijv. SimpleWebAuthn), geen eigen implementatie. RP-ID = de vaste tailnet-hostnaam (HTTPS via Tailscale-certificaat). |
| Rollen | **eigenaar** (alles, incl. start/stop, goedkeuren, configuratie, back-up/herstel) en **kijker** (alleen lezen; geen goedkeuringen, geen secrets, geen logs met details). Rol is serverzijdig gebonden aan het account; de client kiest nooit zijn rol. |
| Sessies | Serverzijdige sessies, willekeurig 256-bit sessie-ID in een `__Host-` cookie (`Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`); korte inactiviteitstime-out (15 min eigenaar, 8 uur kijker), absolute duur 12 uur, rotatie na inloggen en na herbevestiging; uitloggen en "alle sessies beëindigen". Geen tokens in `localStorage`. |
| CSRF | `SameSite=Strict` plus **dubbele bevestiging**: synchronizer-token per sessie in een aparte header (`X-CSRF`) voor elke niet-GET-aanroep, en `Origin`/`Host`-controle; mutaties alleen via POST/PUT/DELETE met `Content-Type: application/json`. |
| Herbevestiging kritieke acties | Een verse passkey-verificatie (≤ 2 min oud) vereist voor: start/stop/pauzeren van agents, goedkeuringen, wijzigen van configuratie, overdracht van eigenaarschap, back-up herstellen, AI-budget/provider wijzigen, accountbeheer. De uitgevoerde actie wordt gekoppeld aan het getoonde voorstel-versienummer (bestaand mechanisme). |
| Brute force / misbruik | Rate limiting per IP en per account; geen informatie over bestaan van accounts; auditlog van elke aanmelding en mislukking. |
| Accountherstel | Bij registratie **minimaal twee passkeys** (iPhone + tweede apparaat/hardwaresleutel) en eenmalige **herstelcodes** (10 stuks, ≥ 128 bit, alleen als hash bewaard, één keer bruikbaar, afgedrukt/offline bewaard). Herstel via herstelcode geeft alleen een sessie om een nieuwe passkey te registreren (en trekt de oude in), vraagt een wachttijd van 1 uur met melding op alle apparaten. Verlies van alles: fysieke herstelprocedure op de VM-console (eigenaar, root-toegang tot de VM) die de rol "eigenaar" opnieuw uitdeelt; deze handeling staat in het auditlog. |
| Beveiligingsheaders | CSP strikt (geen inline scripts), `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'`. |
| Worker-/API-clients | Machine-naar-machine gebruikt mTLS (WORKERPROTOCOL.md), niet de gebruikerssessie. HomeHub later: eigen client-identiteit + scope "lezen en doorsturen", apart akkoord. |

## Tests (RC1)
Kijker kan niet muteren · mutatie zonder CSRF-header/Origin faalt · verlopen sessie/herbevestiging faalt · sessie-fixatie (ID roteert) · cookie-attributen · rate limit · herstelcode éénmalig · rol niet door de client te kiezen. De passkey-handshake zelf wordt met de bibliotheek en een testauthenticator getest, niet nagebouwd.
