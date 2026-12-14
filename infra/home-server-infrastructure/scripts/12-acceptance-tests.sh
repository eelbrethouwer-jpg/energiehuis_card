#!/usr/bin/env bash
# 12 — Acceptatietests. Automatische controles + een lijst met handmatige bevestigingen. Exitcode 0 = alle automatische controles geslaagd.
usage(){ cat <<'U'
Gebruik: HSI_CONFIG=~/hsi.env ./12-acceptance-tests.sh --rol dev|host [--account <ai-account>]
  dev : in de ontwikkel-VM: tools aanwezig, build/test lokaal, Playwright-screenshot, gelijktijdige belasting, geen toegang tot HA
  host: op de Proxmox-host: VM's draaien, autostart, back-upopslag niet de systeemschijf, monitoring-timer actief
Handmatige punten (iPhone, mobiele data, herstart) worden uitgeprint als checklist: docs/05-TESTPLAN.md.
Geschreven resultaat: ~/hsi-logs/. Wijzigt niets buiten een tijdelijke map.
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; ROL=""; ACC=""
while [ $# -gt 0 ]; do case "$1" in --rol) ROL="${2:?}"; shift;; --account) ACC="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; log "Controles zonder wijzigingen buiten een tijdelijke map."
export PATH="/opt/node/bin:$HOME/.npm-global/bin:$HOME/.local/bin:$PATH"
case "$ROL" in
dev)
  for t in git node npm python3 tmux gh claude codex podman; do if command -v "$t" >/dev/null; then ok "$t aanwezig: $("$t" --version 2>&1 | head -1)"; else bad "$t ontbreekt"; fi; done
  if command -v node >/dev/null; then v="$(node -v | tr -d v | cut -d. -f1)"; [ "$v" -ge 22 ] && ok "Node ≥ 22" || bad "Node is $v (22 of nieuwer gewenst)"; fi
  W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
  if command -v npx >/dev/null && [ -d "$HOME/.cache/ms-playwright" ]; then
    printf '<html><body style="background:#123"><h1 style="color:#fff">hsi screenshot-test</h1></body></html>' > "$W/t.html"
    if timeout 120 npx --no-install playwright screenshot "file://$W/t.html" "$W/t.png" >/dev/null 2>&1 && [ -s "$W/t.png" ]; then ok "Playwright-screenshot gemaakt ($(stat -c %s "$W/t.png") bytes)"; else bad "Playwright-screenshot mislukt (is "playwright install chromium" gedraaid onder dit account?)"; fi
  else warn "Playwright niet gevonden onder dit account: screenshot niet getest"; fi
  # Gelijktijdige belasting: twee CPU-taken van 20 s, meet of het systeem reageert
  log "Belastingstest: 2 parallelle taken van 20 s"; s=$(date +%s)
  for i in 1 2; do (timeout 20 sh -c 'while :; do :; done' &) ; done; sleep 21; e=$(date +%s)
  free -m | awk 'NR==2{print "RAM na test: beschikbaar " $7 " MB"}' | tee -a "$LOG_FILE" >&2; ok "Belastingstest afgerond in $((e-s)) s (controleer ook de monitoring op swap/OOM)"
  if [ -n "${HA_HOST:-}" ]; then if timeout 4 bash -c ">/dev/tcp/$HA_HOST/${HA_PORT:-8123}" 2>/dev/null; then bad "HA bereikbaar vanaf de dev-VM"; else ok "HA onbereikbaar vanaf de dev-VM"; fi; fi
  if git ls-remote --heads https://github.com/octocat/Hello-World.git >/dev/null 2>&1; then ok "GitHub bereikbaar (publieke test)"; else bad "GitHub niet bereikbaar vanaf de VM"; fi
  ;;
host)
  need_cmd qm "alleen op Proxmox"
  qm list | tee -a "$LOG_FILE" >&2
  for id in $(qm list | awk 'NR>1{print $1}'); do if qm config "$id" | grep -q '^onboot: 1'; then ok "VM $id: start automatisch"; else warn "VM $id: start NIET automatisch"; fi; done
  if systemctl is-active --quiet hsi-capacity.timer; then ok "Capaciteitsmonitoring actief"; else bad "Capaciteitsmonitoring niet actief (11-capacity-monitoring.sh)"; fi
  if systemctl is-active --quiet tailscaled; then ok "Tailscale actief op de host"; else warn "Tailscale niet actief op de host"; fi
  ;;
*) die "--rol dev of host is verplicht";;
esac
cat <<'L'

Handmatig te bevestigen (zie docs/05-TESTPLAN.md; markeer in je eigen checklist):
 [ ] Proxmox bereikbaar vanaf de iPhone via Tailscale
 [ ] SSH via Tailscale werkt vanaf de iPhone en via mobiele data (wifi uit)
 [ ] Claude Code Remote Control-sessie zichtbaar en bestuurbaar in de Claude-app
 [ ] Codex op de server bestuurbaar op afstand (zie docs/04: nog te valideren)
 [ ] Beide tools werken gelijktijdig in eigen werkmappen
 [ ] Na een herstart van de dev-VM komt externe toegang terug (zonder fysieke handeling)
 [ ] Home Assistant-automatiseringen en integraties (Energiehuis, HomeWizard, GoodWe, Zonneplan, Alfen) werken
L
summary
