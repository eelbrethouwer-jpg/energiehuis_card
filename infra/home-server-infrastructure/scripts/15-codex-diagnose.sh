#!/usr/bin/env bash
# 15 — Diagnose: waarom ziet een NIEUWE Codex-sessie de projectmappen niet die een bestaande sessie wél ziet? ALLEEN LEZEN; geen sudo, geen wijzigingen, geen geheimen in de uitvoer.
usage(){ cat <<'U'
Gebruik (als de gebruiker waaronder Codex draait; draai het in de WERKENDE én in de NIEUWE sessie en vergelijk met diff):
  ./15-codex-diagnose.sh --path <projectmap> [--out <bestand>]
Verzamelt: identiteit (uid/groepen/HOME/cwd/umask), procescontext (ouderketen, cgroup/unit, mount-namespace), padrechten tot aan de projectmap (namei), ACL's, git-"dubious ownership",
Codex-configuratie (alleen een korte lijst sleutels; geen tokens), sandbox-voorzieningen, sessiepersistentie (linger, tmux, Remote Control). Er wordt NIETS aangepast.
U
}
set -uo pipefail
P=""; OUT=""
while [ $# -gt 0 ]; do case "$1" in --path) P="${2:?}"; shift;; --out) OUT="${2:?}"; shift;; --help|-h) usage; exit 0;; *) echo "Onbekende optie: $1" >&2; exit 2;; esac; shift; done
[ -n "$P" ] || { usage >&2; exit 2; }
[ -n "$OUT" ] || OUT="${TMPDIR:-/tmp}/codex-diagnose-$(id -un)-$(date +%Y%m%d-%H%M%S).txt"
umask 077; exec > >(tee "$OUT") 2>&1
sec(){ printf '\n=== %s ===\n' "$1"; }
have(){ command -v "$1" >/dev/null 2>&1; }
echo "codex-diagnose (alleen lezen) $(date -u +%FT%TZ)"
sec "1 Identiteit"; echo "gebruiker: $(id -un) uid=$(id -u) gid=$(id -g) groepen: $(id -Gn)"; echo "HOME=$HOME  SHELL=${SHELL:-?}  umask=$(umask)  cwd=$(pwd)"; echo "CODEX_HOME=${CODEX_HOME:-<niet gezet>}  XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-<niet gezet>}  TMPDIR=${TMPDIR:-<niet gezet>}"
sec "2 Procescontext"; ps -o pid,ppid,user,etime,cmd -p "$$" -p "$PPID" 2>/dev/null | cut -c1-160
echo "cgroup: $(tr '\n' ' ' </proc/self/cgroup 2>/dev/null)"
echo "mount-namespace eigen: $(readlink /proc/self/ns/mnt 2>/dev/null)  init: $(readlink /proc/1/ns/mnt 2>/dev/null || echo 'niet leesbaar')"
echo "no_new_privs/seccomp: $(grep -E '^(NoNewPrivs|Seccomp):' /proc/self/status 2>/dev/null | tr '\n' ' ')"
if have systemctl; then unit="$(systemctl --user status $$ 2>/dev/null | head -1 | cut -c1-120)"; [ -n "$unit" ] && echo "systemd(user) eenheid: $unit"; fi
sec "3 Projectpad: $P"
if [ -e "$P" ]; then
  have namei && namei -l "$P" 2>&1 | cut -c1-160 || ls -ld "$P"
  echo "leesbaar: $([ -r "$P" ] && echo ja || echo NEE)  doorzoekbaar: $([ -x "$P" ] && echo ja || echo NEE)  schrijfbaar(test -w): $([ -w "$P" ] && echo ja || echo nee)"
  have getfacl && { echo "ACL:"; getfacl -p "$P" 2>&1 | head -8; }
  echo "inhoud (eerste 5): $(ls -A "$P" 2>&1 | head -5 | tr '\n' ' ')"
  if have git; then echo "git: $(git -C "$P" rev-parse --show-toplevel 2>&1 | head -2 | tr '\n' ' ')"; echo "safe.directory: $(git config --global --get-all safe.directory 2>/dev/null | head -3 | tr '\n' ' ')"; fi
else echo "PAD BESTAAT NIET (of is niet zichtbaar voor deze gebruiker/mount-namespace): $P"; ls -ld "$(dirname "$P")" 2>&1 | head -2; fi
echo "relevante koppelingen (findmnt, gefilterd):"; have findmnt && findmnt -rn -o TARGET,SOURCE,OPTIONS 2>/dev/null | grep -E " (/srv|/home|/work|/opt)|$(dirname "$P")" | cut -c1-160 | head -8
sec "4 Codex"
if have codex; then echo "codex: $(command -v codex) $(codex --version 2>&1 | head -1)"; else echo "codex niet in PATH voor deze gebruiker"; fi
for d in "${CODEX_HOME:-}" "$HOME/.codex"; do [ -n "$d" ] && [ -d "$d" ] && { echo "map $d: $(stat -c '%a %U:%G' "$d")"; [ -f "$d/auth.json" ] && echo "  auth.json aanwezig ($(stat -c '%a' "$d/auth.json"); inhoud niet getoond)" || echo "  geen auth.json"; [ -f "$d/config.toml" ] && { echo "  config.toml (alleen sleutels van belang):"; grep -E '^(sandbox_mode|approval_policy|model|\[projects|trust_level|network_access|writable_roots)' "$d/config.toml" | cut -c1-120 | sed 's/^/    /'; }; }; done
sec "5 Sandbox-voorzieningen"; have bwrap && echo "bwrap aanwezig" || echo "bwrap niet aanwezig"; echo "unprivileged userns: $(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null || echo 'n.v.t.')  max_user_namespaces=$(cat /proc/sys/user/max_user_namespaces 2>/dev/null || echo '?')"
echo "landlock: $(ls /sys/kernel/security/landlock 2>/dev/null | tr '\n' ' ' || true)$(grep -o 'landlock' /sys/kernel/security/lsm 2>/dev/null | head -1)"
sec "6 Sessiepersistentie"; have loginctl && loginctl show-user "$(id -un)" -p Linger -p State 2>/dev/null | tr '\n' ' '; echo; echo "tmux/screen: $(pgrep -u "$(id -u)" -a 'tmux|screen' 2>/dev/null | head -3 | tr '\n' ';')"
echo "claude/codex-processen: $(pgrep -u "$(id -u)" -af 'claude|codex' 2>/dev/null | cut -c1-110 | head -5 | tr '\n' ';')"
have systemctl && echo "user-units (actief): $(systemctl --user list-units --type=service --state=running --no-legend 2>/dev/null | awk '{print $1}' | head -6 | tr '\n' ' ')"
sec "Klaar"; echo "Uitvoer opgeslagen in: $OUT (0600). Vergelijk: diff <(grep -v '^codex-diagnose\|opgeslagen' WERKEND.txt) <(grep -v '^codex-diagnose\|opgeslagen' NIEUW.txt)"
