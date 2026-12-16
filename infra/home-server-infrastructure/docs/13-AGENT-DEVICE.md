# Werkstroom E — Agent Device: beoordeling en PoC-voorbereiding (16-12-2026)

Beoordeeld: ondiepe kloon van `callstack/agent-device` op `3cf7a372064cfe7d037749116abf5bc9c06dbaca` (versie 0.22.5-dev, 15-12-2026, MIT), alleen gelezen en **niet geïnstalleerd/uitgevoerd**. Niet beoordeeld: de website `agent-device.dev` (niet bereikbaar gecontroleerd), de npm-pakketten zelf, werking op onze hardware.

## 1. Wat het is
Open-source "device layer" voor AI-coding-agents: CLI, MCP-server (`agent-device mcp`) en Node.js-API om apps op simulators/emulators/fysieke apparaten te bedienen via **accessibility-snapshots met refs** (inspect-act-verify), met screenshots, video, logs, netwerk/performance, **replay-scripts** (`.ad`, export naar Maestro-YAML), sessies per git-worktree en host-lokale device-claims. Werkt met Claude Code en Codex (CLI of MCP).

## 2. Ondersteuning (volgens README en installatie-documentatie)
| Onderwerp | Bevinding | Voor ons |
|---|---|---|
| Android | Android SDK + ADB; emulators en fysieke toestellen | Fysiek toestel via ADB mogelijk (**of Eelco een Android-toestel heeft: onbekend**). Emulator vraagt KVM/nested virtualisatie + veel RAM: **past niet** op 12 GB naast HA + dev-VM |
| iOS | **Xcode vereist** (`simctl`, `devicectl`); XCTest voor interacties/fysiek iOS | **macOS vereist.** Een Linux-VM op de ASUS kan geen iOS testen; Eelco's iPhone alleen via een Mac met Xcode |
| Fysieke apparaten | Android (ADB) ja; iOS via Xcode/devicectl (Mac) | Zie boven |
| Web/PWA | **Basis `--platform web`** door `agent-browser` in dezelfde sessie/replay; vereist **Node ≥ 24** (dev-VM heeft Node 24 ✓) | Haalbaar, maar eenvoudiger en robuuster met Playwright (zie §4) |
| Visuele regressie | Screenshots/video/diff van UI-snapshots; **geen** ingebouwde pixelvergelijking zoals Playwright `toHaveScreenshot` gevonden (niet exhaustief gezocht) | Playwright is beter voor pixel-regressie |
| Integratie Claude Code/Codex | CLI-commando's, skills en MCP-config; typed Node-API | Past; MCP geeft een agent extra rechten → alleen in de dev-VM |
| Cloud | DeviceRouter (prepaid, per minuut, **betaald**), device-clouds | **Niet gebruiken** zonder expliciete toestemming (betaalde dienst) |
| Installatie | `npm install -g agent-device@nightly-0.22` (**nightly-tag**) | Nightly = onrustig; vastpinnen op versie + lockfile; `postinstall`/native helpers niet gecontroleerd |
| Geheugen/hardware | Geen cijfers gevonden; Android emulator/Xcode zijn de zware delen | Op de ASUS alleen web/Android-ADB realistisch |

## 3. Past het in TestLab?
TestLab (QUALITY-01) is een geïsoleerde testomgeving die nog **niet** aantoonbaar geïsoleerd is (BLOCKER). Agent Device **voert apps uit en bedient apparaten**: het hoort niet in productie-agents en pas in TestLab als de isolatie bewezen is. Voorstel: eerst losstaand in de dev-VM (geen HA/prod-toegang), daarna evt. als extra worker-soort; het bestaande TestLab wordt niet gewijzigd.

## 4. Wat Agent Device kan vs. wat Playwright beter doet
| Doel | Beste keuze |
|---|---|
| Energiehuis-kaart, BBQ Planner, Douglas Designer, Familieplanner (web/PWA in Chromium/WebKit) | **Playwright** (al in gebruik: bestaande browsertests, device-emulatie, screenshots, axe, `toHaveScreenshot`) |
| Echte iPhone-Safari/standalone-PWA, safe-areas, home-screen-gedrag | Fysiek toestel nodig: Agent Device (via Mac/Xcode) of handmatig; Playwright-WebKit benadert het maar is niet gelijk |
| Native apps / Android-gedrag op toestel | Agent Device (ADB) |
| Een AI-agent die zelf de UI verkent en evidence verzamelt | Agent Device (accessibility-refs, replay) — meerwaarde, ook voor web via `--platform web` |
Conclusie: **voor onze vier webprojecten blijft Playwright de hoofdtool**; Agent Device is nuttig als aanvulling voor (a) agent-gestuurde exploratie met bewijs, (b) fysieke Android/iOS-controle, mits de hardware (Mac/Android-toestel) er is.

## 5. PoC-voorbereiding (niet uitgevoerd; TestLab ongewijzigd)
Doel: vergelijk op de dev-VM, op **fictieve/openbare** pagina's, Playwright met `agent-device --platform web` voor één flow (BBQ Planner: planner openen, formulier invullen, screenshot).
1. Controleer: `node --version` ≥ 24; geen installatie als root; eigen account `claude-worker`.
2. Pin: `npm install --prefix ~/poc/agent-device-poc agent-device@<vaste-versie>` (geen nightly, geen `-g`), `npm ls`, lockfile bewaren; `agent-device doctor`.
3. Voer één replay uit tegen een lokale statische kopie (geen productie, geen HA).
4. Meet: duur, RAM-piek (`/usr/bin/time -v`), stabiliteit (5 herhalingen), evidence (screenshot/accessibility-snapshot).
5. Vergelijk met de bestaande Playwright-test. Beslis: toevoegen / niet.
Acceptatie: draait zonder root/netwerk naar productie; reproduceerbaar 5/5; RAM-piek < 1 GB; geen betaalde dienst; Playwright-uitkomst gelijk.
**GO MET OPMERKINGEN** voor een kleine web-PoC in de dev-VM na akkoord; **NO-GO** voor integratie in TestLab/productie, voor iOS op de ASUS en voor DeviceRouter/cloud.
