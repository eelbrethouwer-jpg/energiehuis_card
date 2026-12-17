#!/usr/bin/env bash
# Acceptatiecontrole Energy Agent op VM 102 (agent-runtime). ALLEEN LEZEN (geen wijzigingen, geen herstart, tenzij --restart-test).
#   Op VM 102 (als root, voor journal/systemd):  ./acceptance-vm102.sh [--instance fixture|live] [--port 8765] [--restart-test]
#   Lokaal zonder systemd (zelfproef):            ./acceptance-vm102.sh --selftest <uitgepakte-.deb-map> <node-binary>
# Uitkomst: PASS / FAIL / SKIP per controle en een eindoordeel. FAIL = niet accepteren. SKIP is geen PASS: zie "Nog handmatig" in docs/ACCEPTATIE-VM102.md.
set -u
INST=fixture; PORT=""; RESTART=0; SELF=""; NODE_BIN="$(command -v node || true)"
while [ $# -gt 0 ]; do case "$1" in --instance) INST="$2"; shift;; --port) PORT="$2"; shift;; --restart-test) RESTART=1;; --selftest) SELF="$2"; NODE_BIN="${3:-$NODE_BIN}"; shift 2;; esac; shift; done
P=0; F=0; K=0; pass(){ echo "PASS  $*"; P=$((P+1)); }; fail(){ echo "FAIL  $*"; F=$((F+1)); }; skip(){ echo "SKIP  $*"; K=$((K+1)); }
if [ "$INST" = live ]; then UNIT=energiehuis-energy-agent-live; PORT="${PORT:-8766}"; else UNIT=energiehuis-energy-agent; PORT="${PORT:-8765}"; fi
STATE=/var/lib/private/$UNIT; [ -d "$STATE" ] || STATE=/var/lib/$UNIT
J(){ curl -fsS -m 5 "$@"; }
SELFPID=""; STUBPID=""; trap '[ -n "$SELFPID" ] && kill "$SELFPID" 2>/dev/null; [ -n "$STUBPID" ] && kill "$STUBPID" 2>/dev/null; [ -n "${TMPD:-}" ] && rm -rf "$TMPD"' EXIT
if [ -n "$SELF" ]; then
  TMPD="$(mktemp -d)"; chmod 755 "$TMPD"; mkdir -p "$TMPD/state"; chown nobody "$TMPD/state"; chmod 700 "$TMPD/state"; STATE="$TMPD/state"; PORT=18765
  sed -e "s|\"statusPort\": [0-9]*|\"statusPort\": $PORT|; s|/var/lib/energiehuis-energy-agent/agent-state.json|$STATE/agent-state.json|; s|http://127.0.0.1:9|http://127.0.0.1:18799|" "$SELF/usr/share/doc/energiehuis-energy-agent/examples/fixture.json.example" > "$TMPD/fixture.json"; chmod 644 "$TMPD/fixture.json"
  # nep-Home Assistant (alleen GET, lege sensorlijst) en een nep-token: de zelfproef gebruikt nooit echte gegevens of tokens
  "$NODE_BIN" -e "require('http').createServer((q,r)=>{r.writeHead(q.method==='GET'?200:405,{'content-type':'application/json'});r.end('[]')}).listen(18799,'127.0.0.1')" & STUBPID=$!
  ( cd "$STATE" && exec env HA_TOKEN=selftest-dummy-token setpriv --reuid=nobody --regid=nogroup --clear-groups "$NODE_BIN" "$SELF/usr/lib/energiehuis-energy-agent/run.cjs" start "$TMPD/fixture.json" >"$TMPD/agent.log" 2>&1 ) & SELFPID=$!
  for _ in $(seq 1 40); do J -o /dev/null "http://127.0.0.1:$PORT/status" 2>/dev/null && break; sleep 0.25; done
  HAVE_SYSTEMD=0
else HAVE_SYSTEMD=$([ -d /run/systemd/system ] && echo 1 || echo 0); fi
echo "== Acceptatiecontrole $UNIT (poort $PORT, systemd=$HAVE_SYSTEMD) =="
# 1. service
if [ "$HAVE_SYSTEMD" = 1 ]; then
  systemctl is-active --quiet "$UNIT" && pass "service $UNIT is actief" || fail "service $UNIT is niet actief"
  [ "$(systemctl show -p NRestarts --value "$UNIT")" -le 1 ] 2>/dev/null && pass "geen herhaalde herstarts (NRestarts=$(systemctl show -p NRestarts --value "$UNIT"))" || fail "service herstart herhaaldelijk"
  [ "$(systemctl show -p DynamicUser --value "$UNIT")" = yes ] && pass "draait onder DynamicUser (geen vaste account, geen root)" || fail "geen DynamicUser"
  mem=$(systemctl show -p MemoryCurrent --value "$UNIT"); [[ "$mem" =~ ^[0-9]+$ ]] && { [ "$mem" -lt 134217728 ] && pass "geheugen $((mem/1048576)) MB (< 128 MB)" || fail "geheugen $((mem/1048576)) MB is te hoog"; } || skip "geheugengebruik niet leesbaar"
  [ "$(systemctl is-enabled "$UNIT" 2>/dev/null)" = enabled ] && pass "service start automatisch bij boot" || skip "service is niet ingeschakeld voor boot (live hoort standaard uit)"
  systemctl is-active --quiet "energiehuis-energy-agent-health@$PORT.timer" && pass "healthcheck-timer actief" || fail "healthcheck-timer niet actief"
  systemctl show -p Result --value "energiehuis-energy-agent-health@$PORT.service" | grep -qE '^(success|)$' && pass "laatste healthcheck: geslaagd" || fail "laatste healthcheck faalde"
  n=$(journalctl -u "$UNIT" -p err --since -24h --no-pager -q 2>/dev/null | wc -l); [ "$n" = 0 ] && pass "journal: geen fouten in 24 uur" || fail "journal: $n foutregel(s) in 24 uur (journalctl -u $UNIT -p err)"
  sec=$(systemd-analyze security "$UNIT" --no-pager 2>/dev/null | tail -1 | grep -oE '[0-9]+\.[0-9]+' | head -1); [ -n "$sec" ] && { awk "BEGIN{exit !($sec<=3.0)}" && pass "systemd-analyze security: $sec (≤ 3.0)" || fail "systemd-analyze security: $sec"; } || skip "systemd-analyze security niet beschikbaar"
else skip "geen systemd: service-, healthcheck-, journal- en beveiligingscontroles overgeslagen"; fi
# 2. state en rechten
if [ -d "$STATE" ]; then
  [ "$(stat -c %a "$STATE")" = 700 ] && pass "statemap $STATE heeft modus 0700" || fail "statemap heeft modus $(stat -c %a "$STATE") (verwacht 700)"
  w=$(find "$STATE" -perm /077 2>/dev/null | wc -l); [ "$w" = 0 ] && pass "geen bestand in de state is groep/wereld-leesbaar" || fail "$w bestand(en) in de state zijn leesbaar voor anderen"
else skip "statemap niet gevonden ($STATE)"; fi
for c in /etc/energiehuis-energy-agent/*.json; do [ -f "$c" ] || continue; if grep -qiE '"(token|password|secret)"|eyJ[A-Za-z0-9_-]{20,}' "$c"; then fail "configuratie $c bevat een token/geheim (hoort in een credential-bestand)"; else pass "configuratie $(basename "$c") bevat geen token"; fi; done
[ -e /etc/energiehuis-energy-agent/credentials/live.token ] && { [ "$(stat -c '%a %U' /etc/energiehuis-energy-agent/credentials/live.token)" = "600 root" ] && pass "live.token is 0600 root" || fail "live.token heeft onveilige rechten"; }
# 3. API
OUT="$(J -D - "http://127.0.0.1:$PORT/api/energiehuis_energy_agent/advice" 2>/dev/null)" || OUT=""
if [ -n "$OUT" ]; then BODY="$(printf '%s' "$OUT" | sed -n '/^\r\{0,1\}$/,$p' | tail -n +2)"
  echo "$BODY" | jq -e '.schema==1 and (.view|type=="object")' >/dev/null 2>&1 && pass "advies-API geeft schema 1 met weergavemodel" || fail "advies-API-antwoord is ongeldig"
  echo "$OUT" | grep -qi '^cache-control: no-store' && pass "API: Cache-Control no-store" || fail "API mist no-store"
  hb=$(echo "$BODY" | jq -r '.view.agent.state' 2>/dev/null); [ "$hb" = live ] && pass "heartbeat: agent is 'live'" || fail "agentstatus is '$hb' (verwacht live)"
  echo "$BODY" | jq -e '[.. | strings | select(test("(?i)bearer |eyJ[A-Za-z0-9_-]{20,}"))] | length==0' >/dev/null 2>&1 && pass "API-antwoord bevat geen token" || fail "API-antwoord bevat een token-achtige tekst"
  echo "$BODY" | jq -e '.view.dataQuality|has("overall")' >/dev/null 2>&1 && pass "gegevenskwaliteit staat in het antwoord ($(echo "$BODY" | jq -r '.view.dataQuality.overall'))" || fail "gegevenskwaliteit ontbreekt"
  echo "$BODY" | jq -e '.view.reliability.level' >/dev/null 2>&1 && pass "betrouwbaarheid staat in het antwoord ($(echo "$BODY" | jq -r '.view.reliability.level'))" || fail "betrouwbaarheid ontbreekt"
else fail "advies-API niet bereikbaar op 127.0.0.1:$PORT"; fi
for m in POST PUT DELETE; do c=$(curl -s -m 5 -o /dev/null -w '%{http_code}' -X $m "http://127.0.0.1:$PORT/api/energiehuis_energy_agent/advice" -H 'content-type: application/json' -d '{}'); case "$c" in 404|403|405) pass "$m wordt geweigerd (HTTP $c)";; *) fail "$m gaf HTTP $c (verwacht 403/404/405)";; esac; done
c=$(curl -s -m 5 -o /dev/null -w '%{http_code}' -H 'Host: evil.example' "http://127.0.0.1:$PORT/status"); [ "$c" = 403 ] && pass "vreemde Host-header wordt geweigerd (DNS-rebinding)" || fail "vreemde Host-header gaf HTTP $c"
# 4. alleen loopback
LISTEN=""
if command -v ss >/dev/null; then LISTEN="$(ss -Hltn "sport = :$PORT" | awk '{print $4}')"
elif [ -r /proc/net/tcp ]; then h=$(printf '%04X' "$PORT"); LISTEN="$(awk -v p=":$h" '$4=="0A" && index($2,p){print ($2 ~ /^0100007F:/ ? "127.0.0.1:x" : $2)}' /proc/net/tcp)"; fi
if [ -z "$LISTEN" ]; then fail "niets luistert op poort $PORT"
elif printf '%s\n' "$LISTEN" | grep -vqE '^(127\.0\.0\.1|\[::1\]):'; then fail "poort $PORT luistert niet alleen op loopback ($LISTEN)"
else pass "poort $PORT luistert uitsluitend op loopback"; fi
# 5. geen schrijfpad naar HA (statisch, uit de geïnstalleerde code)
ROOT="${SELF:+$SELF}"; ROOT="${ROOT:-}"; LIB="$ROOT/usr/lib/energiehuis-energy-agent"; [ -d "$LIB" ] || skip "geïnstalleerde code niet gevonden ($LIB)"
[ -d "$LIB" ] && { grep -rEq "callService|call_service|/api/services|wss?://" "$LIB" 2>/dev/null && fail "code bevat een mogelijk schrijfpad naar Home Assistant" || pass "code bevat geen service-aanroep/WebSocket/POST naar Home Assistant"; }
# 6. optionele herstarttest (verstoort de service even)
if [ "$RESTART" = 1 ] && [ "$HAVE_SYSTEMD" = 1 ]; then
  before=$(find "$STATE" -type f 2>/dev/null | wc -l); pid=$(systemctl show -p MainPID --value "$UNIT"); kill -KILL "$pid"; sleep 20
  systemctl is-active --quiet "$UNIT" && [ "$(systemctl show -p MainPID --value "$UNIT")" != "$pid" ] && pass "na SIGKILL is de service vanzelf herstart (Restart=on-failure)" || fail "service herstartte niet na SIGKILL"
  [ "$(find "$STATE" -type f 2>/dev/null | wc -l)" -ge "$before" ] && pass "state behouden na herstart" || fail "state-bestanden verdwenen na herstart"
elif [ "$RESTART" = 1 ]; then skip "herstarttest vereist systemd"; fi
echo "== Resultaat: $P PASS, $F FAIL, $K SKIP =="; [ "$F" = 0 ] && echo "EINDOORDEEL: GESLAAGD voor de geautomatiseerde controles (SKIP-punten zijn nog handmatig)" || echo "EINDOORDEEL: NIET GESLAAGD"
exit $([ "$F" = 0 ] && echo 0 || echo 1)
