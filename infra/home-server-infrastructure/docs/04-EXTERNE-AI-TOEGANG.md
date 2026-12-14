# 6 (+ onderzoek). Ontwerp veilige externe AI-toegang

## A. Geverifieerd uit officiële Claude Code-documentatie (code.claude.com, opgehaald 14-12-2026)
- **Remote Control** vereist inloggen met claude.ai-abonnement (Pro/Max/Ultra/Team/Enterprise). **API-keys werken niet**; tokens uit `claude setup-token` / `CLAUDE_CODE_OAUTH_TOKEN` **kunnen Remote Control niet opzetten** → eenmalig interactief `claude auth login`. Niet beschikbaar met Bedrock/Vertex/Foundry of aangepaste `ANTHROPIC_BASE_URL`.
- `claude remote-control` (servermodus) met o.a. `--spawn same-dir|worktree|session`, `--capacity N`, `--name`, `--permission-mode`, `--settings`, `-c/--continue`. Eenmalig interactieve bevestigingen (workspace trust, "Enable Remote Control?").
- Alleen **uitgaand HTTPS**, geen inkomende poorten. Transcript staat op Anthropic-servers zolang verbonden. Proces moet blijven draaien (tmux/screen/systemd). Servermodus stopt na ~10 min netwerkuitval. Gecrashte sessies herstelbaar (servermodus, v2.1.238+); sessies hervatbaar ~4 u na stoppen in dezelfde map.
- **Trusted Devices** (Face ID/Touch ID/passkey step-up) voor goedkeuring op iPhone: door Pro/Max/Ultra-gebruiker zelf in te schakelen → *beantwoordt de vraag naar iPhone-goedkeuring voor Claude Code*.
- Claude Code: ≥ 4 GB RAM, Ubuntu 20.04+; installatie `curl -fsSL https://claude.ai/install.sh | bash` of `npm i -g @anthropic-ai/claude-code`. Beheerde instellingen: `/etc/claude-code/managed-settings.json` (hoogste voorrang).
- Plan-limieten (Pro) gelden gedeeld over claude.ai + Claude Code; exacte getallen **niet geverifieerd** → controleer in de accountpagina.

## B. Codex / ChatGPT — **TE VALIDEREN MORGEN** (officiële docs onbereikbaar)
Alleen uit github.com/openai/codex README: installatie via npm `@openai/codex`; "Sign in with ChatGPT" (Plus/Pro/Business/Edu/Enterprise); Codex Web (chatgpt.com/codex) is een **ander product** (cloud-agent); app-server noemt "remote-control peers" incl. ChatGPT-mobiel — **beschikbaarheid/plan/instellen niet geverifieerd.** Config-sleutels (`approval_policy`, `sandbox_mode`) uit geheugen → controleren met `codex --help` / officiële docs. Er mag **geen betaalde API-key** worden aangemaakt zonder expliciete toestemming.

Onderscheid: (1) gewone ChatGPT-chat (geen toegang tot de server); (2) Codex CLI op de dev-VM (ChatGPT-login); (3) Codex Web in de cloud (GitHub-koppeling); (4) extra integraties/API (kosten → verboden zonder toestemming).

## C. Ontwerp
```
iPhone ──(Claude-app: Remote Control, uitgaand HTTPS)──► Anthropic ◄── dev-VM (claude remote-control in systemd --user, account ai-claude)
iPhone ──(Tailscale + SSH key, Termius/Blink)──► dev-VM (tmux) ─► codex (account ai-codex)
ChatGPT (review) ──► GitHub PR's (issue #116 / PR-commentaar)  — geen directe serverkoppeling
```
- **Persistentie/reboot:** `systemd/claude-remote-control.service` (user, linger, Restart=always) → na reboot start de service; eerste keer login + bevestigingen handmatig. Codex: in `tmux`; hervatten met `codex resume` (**te valideren**).
- **Gelijktijdig Claude + Codex:** aparte accounts, aparte worktrees (`~/work/<repo>-claude`, `-codex`), nooit dezelfde branch; Codex bezig met TestLab → niet in dezelfde branches werken.
- **GitHub-auth:** per AI-account een fine-grained PAT of deploy key, beperkt tot benodigde repo's, rechten: contents RW (alleen `claude/*`/`codex/*` branches), pull requests RW; **geen** Actions, admin, workflows. Opslag: bestand 0600 in `~/.config/` (of `systemd-creds`), nooit in repo/env/shell-history. Intrekken: token verwijderen in GitHub-instellingen (+ `gh auth logout`). Branch protection op `main` (vereist review, geen force-push, blokkeert AI-merge) — **bestaan niet gecontroleerd; morgen verifiëren.**
- **Review ChatGPT ↔ Codex:** via PR's/issue #116; ChatGPT leest GitHub, schrijft oordeel in PR-commentaar. Geen automatische koppeling aangenomen.
- **Geheimen:** HA/prod-credentials komen nooit op de dev-VM; `10-security-validation.sh` controleert env en bereikbaarheid.
- **Intrekken van toegang:** Tailscale-device verwijderen, SSH-key uit authorized_keys, `claude auth logout`, `codex logout`, tokens in GitHub intrekken, Remote Control uit via `claude` instellingen.
- **Open risico's:** Remote Control = transcripten bij Anthropic; telefoon kwijt → Trusted Devices + Tailscale-device intrekken; wachtwoordloze toegang tot dev-VM bij gestolen iPhone → Termius met Face ID.
