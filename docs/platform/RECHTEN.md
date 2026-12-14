# PLATFORM-02 — Technisch afgedwongen rechten

De JavaScript-policy (`core/policy.cjs`) is een **tweede** laag tegen fouten en blijft nuttig, maar is geen beveiligingsgrens: wie de code of het proces overneemt, omzeilt haar. De grens wordt gelegd door het besturingssysteem, de container en het netwerk.

## Lagen
| Laag | Maatregel |
|---|---|
| Gebruikers | Elke agent draait als **eigen systeemgebruiker/uid** (bijv. `agent-product`, `agent-energy`) in een eigen container; de runtime-supervisor draait als aparte gebruiker en kan secrets lezen die agents niet kunnen lezen. |
| Bestandsrechten | Datamap per agent `0700` van die uid; secrets per agent `0400` in een aparte map (Docker secrets, `/run/secrets/<agent>/…`), alleen leesbaar voor die agent; code read-only gemount; root-bestandssysteem `read_only: true`; alleen `/data/<agent>` en `/tmp` schrijfbaar. |
| Containers | `cap_drop: [ALL]`, `no-new-privileges`, niet-root, `pids_limit`, geheugen/CPU-limieten, geen `--privileged`, geen Docker-socket, geen host-mounts behalve de eigen datamap; AppArmor-/seccomp-standaardprofiel. |
| Shell | Agents starten geen shell en geen subprocessen (geen `child_process` behalve de Worker-koppeling in Quality); de container-image bevat geen shell/pakketbeheer (distroless of minimale image); uitvoering van code uitsluitend op de TestLab-worker. |
| Netwerk per connector | Per agent een eigen Compose-netwerk + firewallregel (nftables/UFW op de VM): uitgaand alleen naar de hosts/poorten van zijn eigen connectors (bijv. Product → `api.github.com:443`; Energy → HA-VM `:8123`; Pitmaster → HA-VM `:8123`). Al het andere uitgaand: geblokkeerd. Geen inkomend verkeer behalve Control Center via Tailscale. |
| Secrets | Eén secret per agent per connector (eigen token); roteerbaar zonder code-wijziging; nooit in config, image, log of back-up-export (zie BACKUPS.md). |
| Apparaatbesturing | Er bestaat geen connector met schrijfrechten naar apparaten; de netwerkregel laat geen route naar apparaten of HA-service-aanroepen toe buiten de leesroute; `policy.cjs` blokkeert `physical` en `external_write` als extra laag. |

## Home Assistant technisch beperken tot leesacties
Een HA-langlevend token is **niet** read-only en HA kent geen scoped tokens. Daarom meerlaags:
1. **Aparte HA-gebruiker** zonder beheerdersrechten, per agent een eigen token (intrekbaar). Beperkt het bereik van wat HA zelf toestaat, maar sluit schrijven niet technisch uit.
2. **Leesproxy (aanbevolen, minimaal te bouwen onderdeel van `connectors/ha`):** een klein, apart proces (eigen uid, eigen container) dat als enige het HA-token bezit en slechts een vaste lijst **GET-routes** doorgeeft (`/api/states`, `/api/states/<entity>`, `/api/history/period/...`) en WebSocket-commando's `get_states` en `history/history_during_period` (en voor Pitmaster `frontend/get_user_data` met één vaste sleutel). Alles anders → 403 + audit. Agents kennen het HA-token nooit en kunnen alleen de proxy bereiken. Entiteiten kunnen op een allowlist worden beperkt. Dit is een technische afdwinging buiten de agentcode.
3. **Netwerk:** alleen de proxy mag naar de HA-VM (firewall); agents niet.
4. **Detectie:** HA-logboek/auditlog van de proxy; alarm bij elke geweigerde route.
5. **Restrisico (eerlijk):** wie de proxy-container of het HA-token zelf overneemt, kan schrijven. Verkleind door aparte uid, secret `0400`, geen shell in de image, en intrekking van het token. Een echte HA-brede read-only rol bestaat niet; dit blijft een open punt voor de eigenaar (overweeg een dedicated HA-gebruiker met alleen toegang tot de benodigde entiteiten via dashboards/areas waar HA dat ondersteunt).
Voor **GitHub:** fine-grained read-only token (alleen publieke data → geen token). Voor de **HA-app Energy:** bestaande `ha_token`-optie blijft; de app valt buiten de leesproxy zolang hij standalone draait (gedocumenteerd verschil).

## Acceptatietests
Agent-container kan geen ander uid-pad lezen · schrijven buiten `/data` mislukt · uitgaand verkeer naar een niet-toegestane host faalt · HA-proxy weigert POST en elke niet-toegestane route · geen shell in de image · secret van agent A onleesbaar voor agent B.

## RC2 (PLATFORM-12)
`platform/connectors/ha-read-proxy.cjs` is de enige houder van het HA-token: vaste `GET`-routes (`/api/states`, `/api/states/<entiteit>`, `/api/history/period/...` met verplichte, begrensde `filter_entity_id`), optionele entiteit-allowlist, het token van de client wordt nooit doorgegeven, geen redirects, grootte- en time-outlimiet, audit van weigeringen. WebSocket: alleen het filter `allowWsCommand` (`get_states`, `history/history_during_period`, `frontend/get_user_data` met één vaste sleutel) is gebouwd; het transport volgt bij de bouw. In `deploy/compose.yml` heeft **geen enkele agent een HA-secret** en zit de agent op een intern netwerk zonder uitgaand verkeer. Niet geactiveerd; geen echte connector.

## RC3 (PLATFORM-12)
Per agent een eigen proxytoken (alleen als sha256 in de configuratie) en een **verplichte, expliciete** entiteit-allowlist (geen "alles"). `/api/states` en WebSocket-`get_states` worden per agent **gefilterd**; history-resultaten worden op de allowlist gefilterd; antwoorden worden **gestreamd met een harde grens** (afbreken, niet buffer-en). Het WebSocket-transport is gebouwd (`ws-lite`): authenticatie met het proxytoken, commandofilter, schrijfcommando's bereiken HA nooit. Getest met een fictieve gevoelige entiteit en een nagebootste HA; geen echt token. Egress per agent blijft een VM-firewallregel (niet in code bewezen).
