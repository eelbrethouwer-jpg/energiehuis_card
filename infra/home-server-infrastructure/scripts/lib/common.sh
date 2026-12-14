#!/usr/bin/env bash
# Gedeelde hulpfuncties voor alle scripts. Wordt met `source` geladen; voert zelf niets uit.
# Principes: veilig standaardgedrag (dry-run), geen verborgen aannames, niets formatteren of verwijderen, alles gelogd.
set -Eeuo pipefail
IFS=$'\n\t'

SCRIPT_NAME="$(basename "${BASH_SOURCE[1]:-$0}")"
APPLY=0            # 0 = dry-run (standaard), 1 = uitvoeren (alleen met --uitvoeren)
ASSUME_YES=0       # 1 = geen interactieve bevestigingen (alleen voor geautomatiseerde, niet-destructieve stappen)
LOG_DIR="${HSI_LOG_DIR:-${HOME:-/tmp}/hsi-logs}"
mkdir -p "$LOG_DIR" 2>/dev/null || LOG_DIR="/tmp"
LOG_FILE="$LOG_DIR/${SCRIPT_NAME%.sh}-$(date +%Y%m%d-%H%M%S).log"
FAILS=0

_ts(){ date +'%H:%M:%S'; }
log(){  printf '%s [%s] %s\n' "$(_ts)" "INFO " "$*" | tee -a "$LOG_FILE" >&2; }
warn(){ printf '%s [%s] %s\n' "$(_ts)" "LET OP" "$*" | tee -a "$LOG_FILE" >&2; }
ok(){   printf '%s [%s] %s\n' "$(_ts)" "OK   " "$*" | tee -a "$LOG_FILE" >&2; }
bad(){  printf '%s [%s] %s\n' "$(_ts)" "FOUT " "$*" | tee -a "$LOG_FILE" >&2; FAILS=$((FAILS+1)); }
die(){  printf '%s [%s] %s\n' "$(_ts)" "STOP " "$*" | tee -a "$LOG_FILE" >&2; exit 3; }
nogo(){ printf '%s [%s] %s\n' "$(_ts)" "NO-GO" "$*" | tee -a "$LOG_FILE" >&2; exit 2; }

trap 'rc=$?; if [ $rc -ne 0 ] && [ $rc -ne 2 ] && [ $rc -ne 3 ]; then printf "%s [FOUT ] onverwachte fout (exit %s) op regel %s. Log: %s\n" "$(_ts)" "$rc" "$LINENO" "$LOG_FILE" >&2; fi' ERR

# Standaard opties: --uitvoeren, --ja, --help. Rest blijft in ARGS.
ARGS=()
parse_common_args(){
  ARGS=()
  while [ $# -gt 0 ]; do
    case "$1" in
      --uitvoeren) APPLY=1;;
      --ja) ASSUME_YES=1;;
      --help|-h) usage; exit 0;;
      *) ARGS+=("$1");;
    esac
    shift
  done
}
mode_banner(){ if [ "$APPLY" = 1 ]; then warn "MODUS: UITVOEREN (wijzigingen worden doorgevoerd). Log: $LOG_FILE"; else log "MODUS: DRY-RUN (er wordt niets gewijzigd). Gebruik --uitvoeren om uit te voeren. Log: $LOG_FILE"; fi; }

# Voert een commando uit of toont het alleen (dry-run).
run(){ if [ "$APPLY" = 1 ]; then log "uitvoeren: $*"; "$@"; else log "[dry-run] zou uitvoeren: $*"; fi; }
# Idem voor een shell-fragment (bijv. met redirect); alleen gebruiken voor vaste, vertrouwde tekst.
run_sh(){ if [ "$APPLY" = 1 ]; then log "uitvoeren: $1"; bash -c "$1"; else log "[dry-run] zou uitvoeren: $1"; fi; }

need_cmd(){ command -v "$1" >/dev/null 2>&1 || die "Vereist commando ontbreekt: $1 ($2)"; }
need_var(){ local n="$1"; [ -n "${!n:-}" ] || die "Vereiste instelling ontbreekt: $n (zie config/hsi.env.example; geen aannames)"; }
need_root(){ [ "$(id -u)" = 0 ] || die "Dit script moet als root draaien (sudo). Alleen op de bedoelde machine."; }

# Bevestiging voor risicovolle stappen. In dry-run wordt niet gevraagd.
confirm(){
  [ "$APPLY" = 1 ] || return 0
  [ "$ASSUME_YES" = 1 ] && return 0
  local a; printf '%s [VRAAG] %s Typ "ja" om door te gaan: ' "$(_ts)" "$1" >&2; read -r a || true
  [ "$a" = "ja" ] || nogo "Geannuleerd door de gebruiker."
}

# Config laden uit een expliciet pad (nooit uit een verborgen standaardlocatie met geheimen).
load_config(){
  local f="${HSI_CONFIG:-}"
  [ -n "$f" ] || return 0
  [ -r "$f" ] || die "Configuratiebestand niet leesbaar: $f"
  # shellcheck disable=SC1090
  . "$f"
}

# Weigert geheimen op de commandoregel of in config met duidelijke tokenpatronen.
refuse_inline_secrets(){
  for v in "$@"; do
    case "$v" in
      *ghp_*|*github_pat_*|*sk-ant-*|*sk-proj-*|*tskey-*) die "Geheim op de commandoregel of in de config gedetecteerd. Gebruik een bestandspad (…_FILE) met rechten 0600.";;
    esac
  done
}

summary(){
  if [ "$FAILS" -gt 0 ]; then bad "$FAILS controle(s) mislukt. Zie log: $LOG_FILE"; exit 2; fi
  ok "Klaar zonder fouten. Log: $LOG_FILE"
}
