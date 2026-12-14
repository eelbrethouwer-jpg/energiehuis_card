#!/usr/bin/env bash
# 10 — Beveiligingscontrole (ALLEEN LEZEN). Draai in de ontwikkel-VM. Exitcode 0 = GO, 2 = NO-GO.
usage(){ cat <<'U'
Gebruik: HSI_CONFIG=~/hsi.env sudo -E ./10-security-validation.sh [--proxmox]
Controleert (OK/FOUT): AI-accounts zonder sudo/docker/lxd; geen NOPASSWD; SSH-verharding; firewall; luisterende poorten; Tailscale actief;
Home Assistant NIET bereikbaar vanaf de ontwikkel-VM; geen geheimen in de omgeving; beheerde Claude-instellingen aanwezig en niet schrijfbaar voor AI.
Wijzigt niets.
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; load_config; MODE_PVE=0
for a in "${ARGS[@]:-}"; do [ "$a" = "--proxmox" ] && MODE_PVE=1; done
log "Alleen lezen."; need_var AI_USERS
for u in $AI_USERS; do
  id "$u" >/dev/null 2>&1 || { bad "Account $u bestaat niet"; continue; }
  if id -nG "$u" | tr ' ' '\n' | grep -qxE 'sudo|admin|docker|lxd|adm|root|disk|kvm'; then bad "$u zit in een bevoorrechte groep: $(id -nG "$u")"; else ok "$u: geen bevoorrechte groepen"; fi
  if sudo -n -l -U "$u" 2>/dev/null | grep -qiE 'may run|NOPASSWD'; then bad "$u heeft sudo-rechten"; else ok "$u: geen sudo"; fi
  if [ -S /var/run/docker.sock ] && sudo -u "$u" test -w /var/run/docker.sock 2>/dev/null; then bad "$u kan de Docker-socket schrijven (root-gelijkwaardig)"; else ok "$u: geen schrijftoegang tot een root-Docker-socket"; fi
  h="$(getent passwd "$u" | cut -d: -f6)"
  if [ -d "$h" ] && [ "$(stat -c %a "$h")" -le 755 ]; then ok "$u: homemap niet wereld-schrijfbaar"; else bad "$u: homemap heeft onveilige rechten"; fi
done
# NOPASSWD is alleen toegestaan voor het beheeraccount (key-only SSH); voor iedereen anders is het een FOUT.
other="$(grep -rhE 'NOPASSWD' /etc/sudoers /etc/sudoers.d 2>/dev/null | grep -vE '^[[:space:]]*#' | grep -vE "^[[:space:]]*${ADMIN_USER:-__geen__}[[:space:]]" || true)"
if [ -n "$other" ]; then bad "NOPASSWD voor een ander dan het beheeraccount: $other"; else ok "NOPASSWD alleen (hooguit) voor het beheeraccount"; fi
if sshd -T 2>/dev/null | grep -qi '^passwordauthentication no'; then ok "SSH: wachtwoordlogin uit"; else bad "SSH: wachtwoordlogin staat aan"; fi
if sshd -T 2>/dev/null | grep -qi '^permitrootlogin no'; then ok "SSH: root-login uit"; else bad "SSH: root-login staat aan"; fi
if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q 'Status: active'; then ok "Firewall actief"; else bad "Firewall (ufw) niet actief"; fi
pub="$(ss -Hlnt 2>/dev/null | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|::1)' || true)"
if [ -z "$pub" ]; then ok "Geen poorten luisteren op alle interfaces"; else warn "Luisterende poorten (controleer of de firewall ze beperkt): $(echo "$pub" | tr '\n' ' ')"; fi
if command -v tailscale >/dev/null && tailscale status >/dev/null 2>&1; then ok "Tailscale actief"; else bad "Tailscale niet actief"; fi
if [ -n "${HA_HOST:-}" ] && [ "$MODE_PVE" = 0 ]; then
  if timeout 4 bash -c ">/dev/tcp/$HA_HOST/${HA_PORT:-8123}" 2>/dev/null; then bad "Home Assistant ($HA_HOST:${HA_PORT:-8123}) IS bereikbaar vanaf deze ontwikkel-VM: productiescheiding werkt niet"; else ok "Home Assistant is NIET bereikbaar vanaf de ontwikkel-VM"; fi
else warn "HA_HOST niet ingesteld (of --proxmox): bereikbaarheid van Home Assistant niet getest"; fi
if env | grep -Eiq '(ghp_|github_pat_|sk-ant-|sk-proj-|tskey-|HA_TOKEN|SUPERVISOR_TOKEN|ANTHROPIC_API_KEY|OPENAI_API_KEY)'; then bad "Geheim of API-sleutel in de omgeving van dit proces"; else ok "Geen bekende geheimen in de omgeving"; fi
M=/etc/claude-code/managed-settings.json
if [ -f "$M" ] && [ "$(stat -c %U "$M")" = root ]; then ok "Beheerde Claude-instellingen aanwezig (root-eigendom)"; else bad "Beheerde Claude-instellingen ontbreken of zijn niet van root"; fi
for u in $AI_USERS; do if sudo -u "$u" test -w "$M" 2>/dev/null; then bad "$u kan $M schrijven"; else ok "$u kan de beheerde instellingen niet wijzigen"; fi; done
summary
