#!/usr/bin/env bash
# 07 — Bootstrap BINNEN de ontwikkel-VM (Ubuntu Server LTS): pakketten, gescheiden AI-accounts zonder sudo, werkmappen, rootless containers.
# STANDAARD DRY-RUN. Draai als beheeraccount met sudo, nooit als AI-account.
usage(){ cat <<'U'
Gebruik: HSI_CONFIG=~/hsi.env sudo -E ./07-development-bootstrap.sh --node-versie <x.y.z> [--uitvoeren]
Doet:
  - apt-pakketten: git, curl, tmux, build-essential, python3(-venv/-pip), podman, uidmap, slirp4netns, fuse-overlayfs, jq, ripgrep, unzip, xz-utils, htop, sysstat
  - Node.js (officiële tarball van nodejs.org, controlesom uit SHASUMS256.txt) in /opt/node
  - per AI-account (AI_USERS): eigen gebruiker ZONDER sudo en ZONDER docker/lxd-groep, eigen werkmap WORK_ROOT/<account>, linger voor systemd-gebruikersservices,
    subuid/subgid voor rootless containers
  - GEEN Docker-daemon als root en GEEN docker-groep (een docker-groeplid is root-gelijkwaardig). Containers lopen rootless per account (podman; docker-compatibel).
Rollback: `userdel -r <account>` (alleen jij) en `rm -rf /opt/node`; pakketten kunnen blijven staan.
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; NODEV=""
while [ $# -gt 0 ]; do case "$1" in --node-versie) NODEV="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner; need_root; need_var WORK_ROOT; need_var AI_USERS; need_var ADMIN_USER
[[ "$NODEV" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "--node-versie x.y.z is verplicht (kies een actuele LTS, minimaal 22; controleer op nodejs.org)"
. /etc/os-release; [ "${ID:-}" = ubuntu ] || die "Alleen Ubuntu Server LTS (gevonden: ${ID:-?})"
for u in $AI_USERS; do [ "$u" != "$ADMIN_USER" ] || die "AI-account $u is gelijk aan het beheeraccount"; id -nG "$u" 2>/dev/null | tr ' ' '\n' | grep -qxE 'sudo|admin|docker|lxd|adm' && die "$u zit al in een bevoorrechte groep (sudo/docker/lxd/adm): eerst handmatig verwijderen"; done
confirm "Pakketten worden geïnstalleerd, accounts ($AI_USERS) aangemaakt zonder sudo en Node $NODEV in /opt/node gezet."
run apt-get update
run apt-get install -y git curl ca-certificates tmux build-essential python3 python3-venv python3-pip podman uidmap slirp4netns fuse-overlayfs jq ripgrep unzip xz-utils htop sysstat
# Node.js met controlesom
ARCH=x64; T="node-v$NODEV-linux-$ARCH.tar.xz"; W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
if [ -x /opt/node/bin/node ] && [ "$(/opt/node/bin/node -v)" = "v$NODEV" ]; then ok "Node v$NODEV staat al"; else
  run curl -fsSLo "$W/$T" "https://nodejs.org/dist/v$NODEV/$T"; run curl -fsSLo "$W/SHASUMS256.txt" "https://nodejs.org/dist/v$NODEV/SHASUMS256.txt"
  if [ "$APPLY" = 1 ]; then (cd "$W" && grep " $T\$" SHASUMS256.txt | sha256sum -c -) || nogo "Controlesom van Node klopt niet"; fi
  run mkdir -p /opt/node; run tar -xJf "$W/$T" -C /opt/node --strip-components=1
  run_sh "printf 'export PATH=/opt/node/bin:\$PATH\n' > /etc/profile.d/hsi-node.sh"
fi
for u in $AI_USERS; do
  if id "$u" >/dev/null 2>&1; then ok "Account $u bestaat al"; else run useradd --create-home --shell /bin/bash --comment "AI-werkaccount $u (geen sudo)" "$u"; fi
  run passwd -l "$u"                                   # geen wachtwoord: alleen via SSH-sleutel van de beheerder (su via sudo) of via tmux door de beheerder
  run install -d -m 0700 -o "$u" -g "$u" "$WORK_ROOT/$u"
  run_sh "grep -q '^$u:' /etc/subuid || usermod --add-subuids 100000-165535 --add-subgids 100000-165535 '$u'"
  run loginctl enable-linger "$u"
done
run_sh "printf 'umask 027\n' > /etc/profile.d/hsi-umask.sh"
warn "Authenticatie (claude auth login, codex login, gh auth login) kan NIET geautomatiseerd: dat doe jij per account (docs/09-HANDELINGEN-EELCO.md)."
summary
