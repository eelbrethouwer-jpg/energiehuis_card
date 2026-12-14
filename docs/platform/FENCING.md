# PLATFORM-01 — Eigenaarschap en fencing (single-writer)

Doel: één agent voert nooit tegelijk zelfstandig taken uit in twee omgevingen. Eenvoudigste veilige oplossing, zonder gedistribueerde infrastructuur (geen etcd, geen consensus, geen cloud-kluis).

## Waarom `owner.json` niet volstaat
Een lokaal bestand ziet een andere VM niet, wordt mee teruggezet met een oude snapshot en kan door een kloon opnieuw "eigenaar" zijn. Eigenaarschap moet (1) op één gezaghebbende plek staan, (2) bij elke uitvoerende handeling door de *ontvanger* worden gecontroleerd, en (3) een restore of kloon als zodanig herkennen.

## Ontwerp
**Gezaghebbend register** = tabel `ownership` in de SQLite-database van de Platform-VM (één bron van waarheid), met per agent: `agentId`, `owner` (`platform` | `external:<naam>` bijv. `external:ha-app`), `epoch` (monotoon geheel getal), `fence` (willekeurig 256-bit geheim per epoch, alleen als hash opgeslagen), `runtimeId`, `since`, `state` (`owned` | `handing_over` | `quarantined`).

1. **Unieke runtime-identiteit:** `runtimeId` = UUID bij installatie, bewaard samen met `instanceId` = hash(`/etc/machine-id` + VMware-VM-UUID). Wijzigt `instanceId` (kloon, restore naar andere VM, "I copied it") of loopt de klok terug → de runtime start in **quarantaine** (zie 5).
2. **Fencing-token:** elke schrijfactie van een agent naar het platform (advies, goedkeuringsvoorstel, auditregel, status) draagt `(agentId, epoch, fence)`. Het platform weigert (HTTP 409, audit `fenced_write_rejected`) alles met een oudere epoch of verkeerde fence en de agent **stopt zichzelf** (fail-closed). Zo kan een oude VM, snapshot of dubbele proces geen gezaghebbende uitkomst meer schrijven, ook als hij nog draait.
3. **Bescherming dubbele opstart (binnen één VM):** per agent een exclusieve `flock` op het datamapslot plus SQLite `BEGIN IMMEDIATE` bij het claimen; Compose-service met `replicas: 1`. Het tweede proces ziet de lock en start niet.
4. **Gecontroleerde overdracht (platform ↔ extern, bijv. Energy HA-app):** handmatig door de eigenaar in het Control Center met herbevestiging (PLATFORM-04):
   a. register `handing_over` (agent stopt nieuwe analyses, schrijft een checkpoint met hash van het geheugen);
   b. de huidige omgeving wordt bevestigd gestopt (heartbeat stil ≥ 2× interval; bij een externe omgeving bevestigt de eigenaar handmatig én het platform controleert de status-GET van de app);
   c. data wordt gekopieerd (checkpoint-hash moet kloppen);
   d. `epoch+1`, nieuwe `fence`, `owner` gewijzigd;
   e. de nieuwe omgeving start; de oude krijgt een `disabled`-markering (platformzijde: connector weigert; app-zijde: handleiding stap "app stoppen en niet herstarten").
   Terugval = dezelfde procedure in omgekeerde richting. Nooit parallel "voor de zekerheid".
5. **Quarantaine na twijfel (oude snapshot, klok, netwerk):** bij een gewijzigde `instanceId`, een register ouder dan het laatst bekende heartbeatmoment, een onleesbaar register of een ontbrekende `fence` start **geen enkele agent**. Alleen read-only status is zichtbaar. De eigenaar bevestigt in het Control Center welke omgeving gezaghebbend is (verhoogt `epoch`); pas daarna starten agents. Een netwerkonderbreking raakt platform-eigen agents niet (het register is lokaal); een externe eigenaar (HA-app) werkt standalone door zonder platform en schrijft nooit naar het platform.
6. **Detectie van dubbele uitvoering (bij `external`-agents):** de Energy-connector leest read-only de status van de HA-app. Is een agent `platform`-eigen en meldt de app `active` → alarm "dubbele uitvoering", platform pauzeert zijn instantie (de oudste fence wint niet automatisch: de eigenaar beslist).

## Waarom dit volstaat en wat het niet doet
Agents zijn adviserend en read-only; schade van dubbele uitvoering is dubbele/tegenstrijdige adviezen en dubbel auditlog, geen apparaatsturing. Fencing aan de ontvangerzijde (het platform) maakt een zombie-instantie onschadelijk zonder consensussoftware. **Restrisico:** een standalone HA-app naast een platform-eigen agent wordt gedetecteerd, niet technisch voorkomen (de app is bewust zelfstandig); de overdrachtsprocedure en het Control Center-alarm dekken dat. Een kopie van de gehele Platform-VM-schijf mét register op nieuwe hardware wordt door `instanceId` als kloon herkend.

## Acceptatietests (te bouwen in RC1, fictieve agents)
Twee runtimes op één datamap → tweede weigert · oude epoch/fence → 409 en zelfstop · gekloonde `instanceId` → quarantaine · klok terug → quarantaine · onleesbaar register → quarantaine · afgebroken overdracht (a–c) → agent blijft gestopt, geen epoch-wijziging · overdracht heen en terug · register-restore van oude back-up → quarantaine (zie BACKUPS.md).
