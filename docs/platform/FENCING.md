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

## Aanscherping RC2 (reviewbevindingen PLATFORM-09, -10, -11)
- **Vrijgave voor start (PLATFORM-09):** de supervisor start een live-agent pas als de **commitgebonden** vrijgave (review, toestemming, praktijkvalidatie) in de vertrouwde `GateStore` (platformdatabase) staat voor exact de commit in het manifest. Vrijgave komt nooit uit het manifest of van de agent; elke start (handmatig, hervatten, automatische herstart) loopt door dezelfde controle vóór de fork. Fixture-agents starten alleen met `allowFixtures`.
- **Eerste claim, herstart en overdracht zijn gescheiden (PLATFORM-10):** `claim` overschrijft nooit; `restart` is alleen voor de huidige platform-eigenaar en verhoogt epoch + fence; overdracht (`beginHandover` → `completeHandover`) vraagt bevestiging van de eigenaar en een geslaagd checkpoint. Een **exclusieve proceslock** voorkomt twee supervisors op één register. Elke agentschrijfactie loopt via `/agent/v1/report` met epoch + fence; een weigering stopt de agent en blokkeert hem.
- **Quarantaine-redenen:** andere `instanceId`, klok terug, herstelmarkering, of een **externe getuige** (bestand op een andere schijf/NAS, niet in de VM-snapshot) die nieuwer is dan het register. Zonder externe getuige is een snapshot-terugzet met identieke `instanceId` en nieuwere klok **niet detecteerbaar** — dat restrisico staat expliciet in een test. Aanbeveling: getuige op een apart volume; VM-snapshots nooit gebruiken om agents te herstellen zonder `confirmAuthoritative`.
- **Herstel (PLATFORM-11):** `verifyBackup` schrijft een duurzame `RESTORED.marker` in de herstelde map; de `Ownership` die uit die map start, blijft in quarantaine tot `confirmAuthoritative({by})`: fences ingetrokken (`revoked`), epochs omhoog, markering verwijderd. Tokens en certificaten staan niet in de back-up en worden bij herstel opnieuw uitgegeven.
- **Standalone Energy HA-app:** zonder technische stopgrens blijft dubbele uitvoering naast een platform-eigen agent een **gedetecteerd, niet voorkomen** risico (zie boven). Er is geen garantie; de overdrachtsprocedure en het alarm dekken het.

## Aanscherping RC3 (PLATFORM-10, -11, -15, -16)
- **Getuige per agent + lease:** de externe getuige bewaart per agent de hoogste epoch en één `runId`. Elke hartslag leest de runtime de getuige opnieuw: een achterlopende agent (ook als een andere agent hoger staat), een tweede runtime met dezelfde `instanceId` (andere `runId`) of verlies van de getuige tijdens het draaien geeft direct quarantaine en de supervisor stopt alle agents. Zonder getuige blijft een snapshot-terugzet ongedetecteerd; daarom vereist `allowLive` een getuige.
- **Overdracht:** alleen via `supervisor.handover`: het proces wordt gestopt en bewezen gestopt, een checkpoint-sha256 is verplicht; de aanroeper kan dat niet zelf beweren.
- **Herstel:** de herstelmarkering staat al in de staging vóór de extractie; alleen een volledig geverifieerd herstel wordt atomisch gepromoot; een ongeverifieerde markering kan niet worden bevestigd; bevestigen trekt alle vrijgaven in. `dataDir` is verplicht (alleen `fixtureMode` mag zonder).
- **Vrijgave tijdens uitvoering (PLATFORM-15):** vrijgave is gebonden aan commit én sha256 van het geladen bestand; de supervisor controleert bij elke hartslag en per timer; intrekken stopt het proces; ook elke agentschrijfactie controleert de vrijgave opnieuw (ook ná het lezen van de body, tegen TOCTOU). Deze release candidate is fixture-only (`allowLive` standaard uit).
- **Agent-API (PLATFORM-16):** een ongeldig, onbekend of niet-loopback verzoek heeft nooit effect op een agent; alleen een geldige eigen epoch+fence kan schrijven of zichzelf stoppen.
