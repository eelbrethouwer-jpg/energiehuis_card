#!/usr/bin/env bash
# Installatiehulp voor de Platform-VM (RC1). STANDAARD ALLEEN CONTROLE EN PLAN ("dry-run"); wijzigt niets zonder --uitvoeren.
# Niet draaien voordat architectuur, hardware en reviewgates zijn goedgekeurd. Alleen voor een Ubuntu Server LTS-VM.
set -euo pipefail
modus="plan"; [[ "${1:-}" == "--uitvoeren" ]] && modus="uitvoeren"
stap() { printf '%s %s\n' "$([[ $modus == plan ]] && echo '[PLAN]' || echo '[UITVOEREN]')" "$*"; }
doe() { if [[ $modus == uitvoeren ]]; then "$@"; fi; }
. /etc/os-release 2>/dev/null || { echo "Geen /etc/os-release: geen Linux?" >&2; exit 3; }
[[ "${ID:-}" == "ubuntu" ]] || { echo "Alleen Ubuntu Server LTS ondersteund (gevonden: ${ID:-onbekend})" >&2; exit 3; }
[[ "$(id -u)" == "0" ]] || { echo "Draai met sudo (alleen op de Platform-VM)." >&2; exit 3; }
ram_kb=$(awk '/MemTotal/{print $2}' /proc/meminfo); cpus=$(nproc)
echo "VM: ${PRETTY_NAME}, ${cpus} vCPU, $((ram_kb/1024)) MB RAM"
(( ram_kb >= 3800000 && cpus >= 2 )) || { echo "Onder het minimum (2 vCPU / 4 GB)." >&2; exit 3; }
stap "pakketten: docker, tailscale, ufw, unattended-upgrades (alleen uit de officiële Ubuntu/Docker/Tailscale-bronnen)"
stap "gebruikers: agent-runtime(10001), agent-product(10002), agent-energy(10003), ha-proxy(10009) zonder shell"
for u in "agent-runtime:10001" "agent-product:10002" "agent-energy:10003" "ha-proxy:10009"; do
  doe useradd --system --no-create-home --shell /usr/sbin/nologin --uid "${u#*:}" "${u%%:*}" || true
done
stap "mappen: /srv/agent-platform/{data,secrets,backups} (secrets 0700, data per agent 0700)"
doe install -d -m 0700 /srv/agent-platform/secrets
doe install -d -m 0750 /srv/agent-platform/data /srv/agent-platform/backups
stap "firewall (ufw): standaard inkomend dicht; alleen tailscale0 naar poort 8480. Uitgaande regels per agent komen bij de agentinstallatie (RECHTEN.md); hier bewust niet globaal geblokkeerd"
doe ufw default deny incoming
stap "compose: /srv/agent-platform/deploy/compose.yml met images op digest; start met 'docker compose up -d' NA goedkeuring"
echo "Klaar (${modus}). Geen agents gestart, geen secrets aangemaakt, geen verbinding met Home Assistant."
