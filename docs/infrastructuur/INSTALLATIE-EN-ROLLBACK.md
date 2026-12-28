# Installatie en rollback

Niets hiervan is uitgevoerd. Elke fase begint pas na afzonderlijk akkoord. Fase A is op zichzelf al bruikbaar.

## Vooraf controleren (alleen lezen)

1. Home Assistant → Instellingen → Info: versie **2026.12.1 of nieuwer**. Lager: eerst HA bijwerken, of stoppen.
2. Proxmox-shell, vier leescommando's:
   ```
   pveversion
   qm list
   pvesm status
   cat /etc/pve/jobs.cfg
   ```
   De VM-namen moeten zijn: homeassistant, ai-development, agent-runtime, app-hosting, planner-recovery, ai-acceptance. De server heet `pve`. Wijkt iets af, dan passen we eerst de VM-lijst in `scripts/build-infrastructure-dashboard.cjs` aan.
3. Maak een HA-back-up en noteer het tijdstip.

| Proxmox-versie | Gevolg |
|---|---|
| 9.x | rol PVEAuditor is genoeg; meldingen over updates pas vanaf pve-manager 9.2.31 |
| 8.x | schijfgebruik en adres binnen een VM blijven leeg: dat vraagt daar een ruimer recht, dat we **niet** geven |

## Fase A — leestoegang en integratie

**1. Gebruiker en token in Proxmox** (Datacenter → Permissions). Dit is een wijziging in toegangsrechten en vraagt apart akkoord.
- Users → Add: `homeassistant`, realm *Proxmox VE authentication server*. Geen beheergroep.
- API Tokens → Add: gebruiker `homeassistant@pve`, token-ID `ha-lezen`, **Privilege Separation aan**. Het geheim verschijnt één keer: direct in stap 3 invullen, nooit in een chat plakken.
- Permissions → Add → User Permission: pad `/`, gebruiker `homeassistant@pve`, rol `PVEAuditor`, Propagate aan.
- Permissions → Add → API Token Permission: pad `/`, token `homeassistant@pve!ha-lezen`, rol `PVEAuditor`, Propagate aan.

Gebruik niet het token van de Cockpit Collector. Zo kan elk token los worden ingetrokken.

**2. Integratie installeren.** Instellingen → Marketplace (HACS) → aangepaste repository `https://github.com/dougiteixeira/proxmoxve` → *Proxmox VE Custom* → versie **7.0.0** → HA herstarten.

**3. Integratie toevoegen.** Instellingen → Apparaten & diensten → toevoegen → *Proxmox VE Custom*.
- Host: het adres van de Proxmox-server, zonder `https://`. Poort 8006.
- Gebruiker `homeassistant`, realm `pve`, tokennaam `ha-lezen`, geheim uit stap 1.
- SSL-controle: het liefst aan, met de inhoud van `/etc/pve/pve-root-ca.pem` bij CA-bundel. Uit kan binnen het eigen netwerk, maar is minder zeker.
- Server `pve`, alle zes VM's, opslag `local` en `local-lvm`, fysieke schijven aan.
- Entiteit-ID's: **Extended**, voorvoegsel `pve`. Deze keuze is later niet eenvoudig te wijzigen.
- Laat *cluster HA administration* leeg.

**4. Controle op rechten.** Zoek bij Entiteiten op `button.pve_`: er mag er **geen** zijn. Zijn er knoppen, dan heeft het token te veel rechten of konden de rechten niet worden gelezen. Stop dan en controleer stap 1.

**5. Uitgeschakelde sensoren aanzetten.** Instellingen → Entiteiten → filter "uitgeschakeld", zoek op `pve_`, en zet aan:
- `sensor.pve_node_pve_backup_last`, `binary_sensor.pve_node_pve_backup_status`, `sensor.pve_node_pve_swap_used_perc`
- per VM: `…_memory_total`, `…_cpu_of_host`, `…_network_in`, `…_network_out`

**6. Dashboard.** Instellingen → Dashboards → nieuw leeg dashboard "Infrastructuur" → bewerken → *Ruwe configuratie-editor* → inhoud van `homeassistant/infrastructuur/infrastructuur_dashboard.yaml` plakken. De agentvakken melden nog "geen gegevens"; de rest werkt. Een ongebruikte VM-regel mag weg.

**Rollback A:** dashboard verwijderen → integratie verwijderen → in Marketplace verwijderen → HA herstarten → in Proxmox token en gebruiker verwijderen. Proxmox en de VM's zijn dan in de oude staat.

## Fase B — Infrastructure Agent

1. Bestaand app-kanaal `beta-apps` gebruiken; het bouwscript neemt de Infrastructure Agent nu mee. Eerst nodig, elk met apart akkoord: merge van de pull request en daarna het bijwerken van tak `beta-apps`. De Energy Agent Beta in dat kanaal verandert daar niet door.
2. HA → Personen → Gebruikers: maak `infrastructure-agent`, **geen beheerder**, alleen lokaal netwerk. Maak met die gebruiker een langdurig token.
3. App *Infrastructure Agent* installeren, token invullen bij de opties, starten. De app start niet vanzelf na een herstart (`boot: manual`); zet dat pas aan na een week goed werken.
4. `infrastructuur_sensoren.yaml` in `/config/packages/` zetten (**bestandsnaam met onderstrepingstekens**: HA weigert een streepje). In `configuration.yaml` moet onder `homeassistant:` staan: `packages: !include_dir_named packages`. Eerst "Configuratie controleren", dan herstarten.
5. Controle: `sensor.infrastructure_agent` toont binnen drie minuten een oordeel.

**Rollback B:** app stoppen en verwijderen → `infrastructuur_sensoren.yaml` weghalen → HA herstarten. Fase A blijft werken.

## Fase C — stroommeting

1. Slimme stekker met energiemeting, bij voorkeur een model waarvan schakelen te vergrendelen is. **Aansluiten vraagt één keer netjes uitzetten van de server**; kies zelf het moment.
2. In de app-opties `power_entity` en/of `energy_entity` invullen. In het dashboard de twee ID's `sensor.proxmox_stekker_vermogen` en `sensor.proxmox_stekker_energie` vervangen door de echte.
3. Instellingen → Energie → Individuele apparaten → stekker toevoegen.
4. Zonder stekker kan een schatting: `estimated_idle_watt` en `estimated_max_watt`. Die blijft als "geschat" zichtbaar.

**Rollback C:** opties leegmaken en het apparaat uit het Energiedashboard halen.

## Fase D — cockpit

Zie [COCKPIT-KOPPELING.md](COCKPIT-KOPPELING.md). Pas na fase B en minstens een week betrouwbare gegevens.

## Niet doen

PVE-mods op de Proxmox-server installeren voor extra temperaturen (wijzigt Proxmox zelf) · een beheerdersrol geven · de Collector uitzetten · iets aan firewall of netwerk wijzigen. Kan HA de server op poort 8006 niet bereiken, dan is dat een apart besluit.
