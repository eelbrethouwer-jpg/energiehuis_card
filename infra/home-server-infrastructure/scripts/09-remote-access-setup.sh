#!/usr/bin/env bash
# 09 — Externe toegang: Tailscale + OpenSSH-verharding + firewall (BINNEN de ontwikkel-VM of op de Proxmox-host). STANDAARD DRY-RUN.
usage(){ cat <<'U'
Gebruik: HSI_CONFIG=~/hsi.env sudo -E ./09-remote-access-setup.sh [--uitvoeren] [--ssh-alleen-tailscale]
  - installeert Tailscale uit de officiële apt-repository (geen `curl | sh`); inloggen (tailscale up) doe je ZELF via de getoonde URL — geen auth-sleutel in dit script
  - OpenSSH: alleen sleutels, geen root, alleen ADMIN_USER (AI-accounts krijgen GEEN directe SSH-login); configuratie wordt met `sshd -t` gevalideerd vóór herladen
  - UFW: alles inkomend dicht, alleen interface tailscale0 mag naar SSH (22)
Tailnet-ACL (in de Tailscale-beheerconsole, door jou): zie docs/04-EXTERNE-AI-TOEGANG.md en config/tailscale-acl.example.json.
Rollback: `rm /etc/ssh/sshd_config.d/10-hsi.conf && systemctl reload ssh`; `ufw disable`; `tailscale down`.
Let op: een fout in SSH/firewall kan je buitensluiten. Houd een tweede toegang (Proxmox-console) open tijdens deze stap.
U
}
DIR="$(cd "$(dirname "$0")" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; load_config; mode_banner; need_root; need_var ADMIN_USER
. /etc/os-release; [ "${ID:-}" = ubuntu ] || [ "${ID:-}" = debian ] || die "Alleen Ubuntu/Debian"
id "$ADMIN_USER" >/dev/null 2>&1 || die "Beheeraccount $ADMIN_USER bestaat niet"
[ -s "/home/$ADMIN_USER/.ssh/authorized_keys" ] || nogo "$ADMIN_USER heeft geen SSH-sleutel in authorized_keys: SSH met wachtwoord uitschakelen zou je buitensluiten."
confirm "Tailscale wordt geïnstalleerd, SSH verhard (sleutel-only, alleen $ADMIN_USER) en UFW ingeschakeld (alleen tailscale0)."
if ! command -v tailscale >/dev/null; then
  run_sh "install -d -m 0755 /usr/share/keyrings && curl -fsSL https://pkgs.tailscale.com/stable/ubuntu/\$(. /etc/os-release; echo \$VERSION_CODENAME).noarmor.gpg -o /usr/share/keyrings/tailscale-archive-keyring.gpg"
  run_sh "curl -fsSL https://pkgs.tailscale.com/stable/ubuntu/\$(. /etc/os-release; echo \$VERSION_CODENAME).tailscale-keyring.list -o /etc/apt/sources.list.d/tailscale.list"
  run apt-get update; run apt-get install -y tailscale ufw
else ok "Tailscale aanwezig"; fi
CONF=/etc/ssh/sshd_config.d/10-hsi.conf
run_sh "cat > $CONF <<EOF2
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
PubkeyAuthentication yes
AllowUsers $ADMIN_USER
X11Forwarding no
MaxAuthTries 3
EOF2"
if [ "$APPLY" = 1 ]; then sshd -t || { rm -f "$CONF"; die "sshd-configuratie ongeldig: wijziging teruggedraaid"; }; run systemctl reload ssh; fi
run ufw default deny incoming; run ufw default allow outgoing
run ufw allow in on tailscale0 to any port 22 proto tcp
confirm "UFW wordt NU ingeschakeld. Controleer dat je via Tailscale of de console bereikbaar blijft."
run ufw --force enable
log "Volgende stap (handmatig): sudo tailscale up --hostname=<naam>  → open de getoonde URL op je iPhone en keur het apparaat goed. Geen auth-sleutel op de commandoregel."
summary
