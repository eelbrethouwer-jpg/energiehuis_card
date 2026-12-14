#!/usr/bin/env bash
# 08 — AI-hulpmiddelen per account: Claude Code, OpenAI Codex CLI, GitHub CLI, Playwright + browsers; beheerde beleidsinstellingen.
# STANDAARD DRY-RUN. Draai als beheeraccount met sudo (installeert per account via `sudo -u`).
usage(){ cat <<'U'
Gebruik: HSI_CONFIG=~/hsi.env sudo -E ./08-ai-tools-setup.sh [--uitvoeren]
Per account in AI_USERS:
  - Claude Code via de officiële installer (https://claude.ai/install.sh) of npm; Codex CLI via npm (@openai/codex); gh via apt (officiële GitHub-repo)
  - Playwright (chromium) onder dat account
  - /etc/claude-code/managed-settings.json (Linux-pad volgens de officiële documentatie): weigert lezen van geheimbestanden en gevaarlijke commando's
  - ~/.codex/config.toml met voorzichtige standaard (workspace-write + goedkeuring op verzoek) — SLEUTELNAMEN TE VERIFIËREN met `codex --help` (officiële docs waren niet raadpleegbaar)
Inloggen gebeurt NIET hier. Geen API-sleutels, geen betaalde API.
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; load_config; mode_banner; need_root; need_var AI_USERS; need_var WORK_ROOT; need_cmd npm "draai eerst 07 (Node.js)"
export PATH="/opt/node/bin:$PATH"
confirm "Tools worden geïnstalleerd voor: $AI_USERS. Er worden GEEN inloggegevens aangemaakt."
for u in $AI_USERS; do id "$u" >/dev/null 2>&1 || die "Account $u ontbreekt (draai eerst 07)"; done
# GitHub CLI (officiële apt-repo)
if ! command -v gh >/dev/null; then
  run_sh "install -d -m 0755 /etc/apt/keyrings && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/githubcli.gpg && chmod go+r /etc/apt/keyrings/githubcli.gpg"
  run_sh "echo 'deb [arch=amd64 signed-by=/etc/apt/keyrings/githubcli.gpg] https://cli.github.com/packages stable main' > /etc/apt/sources.list.d/github-cli.list"
  run apt-get update; run apt-get install -y gh
else ok "gh aanwezig: $(gh --version | head -1)"; fi
for u in $AI_USERS; do
  log "== account $u =="
  run sudo -u "$u" -H bash -lc 'export PATH=/opt/node/bin:$PATH; npm config set prefix "$HOME/.npm-global"'
  run sudo -u "$u" -H bash -lc 'export PATH=/opt/node/bin:$HOME/.npm-global/bin:$PATH; npm install -g @openai/codex'
  run sudo -u "$u" -H bash -lc 'export PATH=/opt/node/bin:$HOME/.npm-global/bin:$PATH; npm install -g @anthropic-ai/claude-code@latest'
  run sudo -u "$u" -H bash -lc 'export PATH=/opt/node/bin:$HOME/.npm-global/bin:$PATH; npm install -g playwright && playwright install chromium'
  run_sh "grep -q 'npm-global' /home/$u/.profile || printf '\nexport PATH=/opt/node/bin:\$HOME/.npm-global/bin:\$PATH\n' >> /home/$u/.profile"
  if [ ! -e "/home/$u/.codex/config.toml" ]; then
    run install -d -m 0700 -o "$u" -g "$u" "/home/$u/.codex"
    run_sh "install -m 0600 -o $u -g $u '$DIR/../config/codex-config.toml' /home/$u/.codex/config.toml"
  else ok "Codex-configuratie van $u bestaat al: niet overschreven"; fi
done
run install -d -m 0755 /etc/claude-code
run install -m 0644 "$DIR/../config/claude-managed-settings.json" /etc/claude-code/managed-settings.json
warn "Beheerde instellingen staan alleen in /etc (root-eigendom): AI-accounts kunnen ze niet wijzigen. Controleer met 10-security-validation.sh."
summary
