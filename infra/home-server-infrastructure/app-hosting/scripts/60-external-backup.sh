#!/usr/bin/env bash
# 60 — Periodieke externe VM-back-up (Proxmox-host) naar een los aangesloten HDD. STANDAARD DRY-RUN. Formatteert, partitioneert en wist NIETS.
usage(){ cat <<'U'
Gebruik (op de Proxmox-host, als root): HSI_CONFIG=~/hsi.env ./60-external-backup.sh --mount <koppelpunt> --storage <pve-opslag-id> --vmids "100 101 102 103" [--min-free-gb 60] [--uitvoeren] [--prune --keep-last N]
Voorcontrole (anders NO-GO), alles moet kloppen:
  1. koppelpunt is een echt koppelpunt en NIET dezelfde schijf als het systeem (/);
  2. markerbestand `<koppelpunt>/.hsi-backup-disk` (eenmalig door Eelco aangemaakt) bevat `UUID=<uuid>` en die UUID is de UUID van het bestandssysteem dat nu op het koppelpunt zit
     (disk-identiteit; een andere schijf met een gekopieerd markerbestand wordt geweigerd);
  3. de PVE-opslag staat in storage.cfg met type `dir`, `path` = dit koppelpunt (realpath), `content` bevat `backup` en `is_mountpoint` staat aan (PVE schrijft niet bij een ontkoppelde schijf);
  4. voldoende vrije ruimte, geen andere vzdump actief.
Back-up: `vzdump --mode snapshot --compress zstd --prune-backups keep-all=1` (overschrijft een eventuele retentie in de opslagconfiguratie: DE BACK-UP VERWIJDERT ZELF NIETS).
Daarna: `zstd -t` op een nieuw archief PER VM (ontbreekt er één = fout), export van de host-configuratie en een samenvatting.
Oude back-ups opruimen gebeurt NOOIT standaard. Eerst toont het script wat opgeruimd zou worden (`pvesm prune-backups --dry-run`, alleen genoemde VM's); pas met `--prune --keep-last N` (N >= 2) en
alleen als ALLE nieuwe archieven zijn geverifieerd, wordt dat echt uitgevoerd. Ontkoppelen en loskoppelen doet Eelco.
U
}
DIR="$(cd "$(dirname "$0")/../../scripts" && pwd)"; . "$DIR/lib/common.sh"
parse_common_args "$@"; set -- "${ARGS[@]:-}"; MNT=""; STORE=""; VMIDS=""; KEEP=""; MINGB=60; PRUNE=0
while [ $# -gt 0 ]; do case "$1" in --mount) MNT="${2:?}"; shift;; --storage) STORE="${2:?}"; shift;; --vmids) VMIDS="${2:?}"; shift;; --keep-last) KEEP="${2:?}"; shift;; --prune) PRUNE=1;; --min-free-gb) MINGB="${2:?}"; shift;; "") ;; *) die "Onbekende optie: $1";; esac; shift; done
load_config; mode_banner
: "${VZDUMP_BIN:=vzdump}" "${PVESM_BIN:=pvesm}" "${MOUNTPOINT_BIN:=mountpoint}" "${FINDMNT_BIN:=findmnt}" "${STORAGE_CFG:=/etc/pve/storage.cfg}"
[ -n "$MNT" ] && [ -n "$STORE" ] && [ -n "$VMIDS" ] || die "--mount, --storage en --vmids zijn verplicht (geen aannames)"
[[ "$MINGB" =~ ^[0-9]+$ ]] || die "--min-free-gb moet een getal zijn"
[[ "$STORE" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || die "Ongeldige opslagnaam"
if [ "$PRUNE" = 1 ]; then [[ "$KEEP" =~ ^[2-9]$|^[1-9][0-9]$ ]] || die "--prune vereist --keep-last N met N tussen 2 en 99 (minimaal 2 om nooit de enige back-up te verwijderen)"; else [ -z "$KEEP" ] || die "--keep-last heeft alleen zin met --prune (opruimen gebeurt nooit standaard)"; fi
IFS=" " read -ra VMS <<<"$VMIDS"   # (IFS in common.sh is bewust zonder spatie)
[ "${#VMS[@]}" -ge 1 ] || die "Geen VM-ID's opgegeven"
for v in "${VMS[@]}"; do [[ "$v" =~ ^[0-9]{3,9}$ ]] || die "Ongeldig VM-ID: $v"; done
# 1. koppelpunt en niet de systeemschijf
"$MOUNTPOINT_BIN" -q "$MNT" || nogo "$MNT is geen koppelpunt: schijf niet aangesloten/gekoppeld (zo schrijven we nooit per ongeluk naar de systeemschijf)."
RMNT="$(realpath -e "$MNT")" || nogo "$MNT bestaat niet"
[ "$RMNT" != "/" ] || nogo "koppelpunt is de root van het systeem"
SRC_MNT="$("$FINDMNT_BIN" -no SOURCE --target "$RMNT" 2>/dev/null || true)"; SRC_ROOT="$("$FINDMNT_BIN" -no SOURCE --target / 2>/dev/null || true)"
[ -n "$SRC_MNT" ] || nogo "kan het apparaat achter $RMNT niet bepalen (findmnt)"
[ "$SRC_MNT" != "$SRC_ROOT" ] || nogo "$RMNT zit op hetzelfde apparaat als het systeem ($SRC_ROOT): dat is niet de externe schijf"
# 2. disk-identiteit: UUID in marker == UUID van het gekoppelde bestandssysteem
[ -f "$RMNT/.hsi-backup-disk" ] || nogo "Markerbestand $RMNT/.hsi-backup-disk ontbreekt: onbekende schijf. Eelco maakt dit bestand eenmalig aan op de bedoelde schijf (inhoud: UUID=<uuid van de schijf>, zie 'findmnt -no UUID $RMNT')."
WANT_UUID="$(sed -n 's/^UUID=\([A-Za-z0-9-]\{8,\}\)[[:space:]]*$/\1/p' "$RMNT/.hsi-backup-disk" | head -1)"
[ -n "$WANT_UUID" ] || nogo "Markerbestand bevat geen regel 'UUID=<uuid>': schijf-identiteit kan niet worden vastgesteld."
GOT_UUID="$("$FINDMNT_BIN" -no UUID --target "$RMNT" 2>/dev/null || true)"
[ -n "$GOT_UUID" ] || nogo "kan de UUID van het bestandssysteem op $RMNT niet bepalen"
[ "$WANT_UUID" = "$GOT_UUID" ] || nogo "UUID-mismatch: markerbestand zegt $WANT_UUID, de gekoppelde schijf heeft $GOT_UUID. Dit is NIET de bedoelde schijf."
# 3. PVE-opslagconfiguratie
[ -r "$STORAGE_CFG" ] || nogo "kan $STORAGE_CFG niet lezen (PVE-opslagconfiguratie niet te controleren)"
CFG="$(awk -v id="$STORE" '/^[A-Za-z]+: /{inb=($2==id); if(inb){print "type " substr($1,1,length($1)-1)}; next} inb && NF{print $1" "$2}' "$STORAGE_CFG")"
[ -n "$CFG" ] || nogo "PVE-opslag '$STORE' staat niet in $STORAGE_CFG."
cfgv(){ printf '%s\n' "$CFG" | awk -v k="$1" '$1==k{print $2; exit}'; }
[ "$(cfgv type)" = dir ] || nogo "PVE-opslag '$STORE' is van type '$(cfgv type)', verwacht 'dir'."
SPATH="$(cfgv path)"; [ -n "$SPATH" ] && [ "$(realpath -e "$SPATH" 2>/dev/null || echo "$SPATH")" = "$RMNT" ] || nogo "PVE-opslag '$STORE' wijst naar '$SPATH', niet naar $RMNT: back-ups zouden op een andere plek terechtkomen."
case ",$(cfgv content)," in *,backup,*) ;; *) nogo "PVE-opslag '$STORE' heeft geen content-type 'backup' (content: $(cfgv content))." ;; esac
case "$(cfgv is_mountpoint)" in 1|yes|true) ;; *) nogo "PVE-opslag '$STORE' heeft geen 'is_mountpoint 1': bij een niet-gekoppelde schijf zou PVE naar de systeemschijf schrijven.";; esac
"$PVESM_BIN" status 2>/dev/null | awk '{print $1}' | grep -qx "$STORE" || nogo "PVE-opslag '$STORE' is niet actief/bekend bij pvesm."
# 4. ruimte en concurrentie
free_gb="$(df -Pk "$RMNT" | awk 'NR==2{printf "%d",$4/1024/1024}')"; [ "$free_gb" -ge "$MINGB" ] || nogo "Te weinig vrije ruimte op $RMNT: ${free_gb} GB < ${MINGB} GB."
if pgrep -x vzdump >/dev/null 2>&1; then nogo "Er loopt al een vzdump."; fi
ok "Voorcontrole geslaagd: $RMNT = bedoelde schijf (UUID $GOT_UUID, niet het systeem), opslag '$STORE' (dir, path, backup, is_mountpoint) klopt, ${free_gb} GB vrij."
REF="$RMNT/.hsi-run-ref"; [ "$APPLY" = 1 ] && { : > "$REF"; sleep 1; }
for v in "${VMS[@]}"; do run "$VZDUMP_BIN" "$v" --storage "$STORE" --mode snapshot --compress zstd --prune-backups "keep-all=1" --notes-template '{{guestname}} {{vmid}}'; done
if [ "$APPLY" = 1 ]; then
  ts="$(date -u +%Y%m%d-%H%M%S)"; hc="$RMNT/hostconfig"; mkdir -p "$hc"; umask 077
  tar -C / -czf "$hc/pve-host-$ts.tar.gz" etc/pve etc/network/interfaces etc/hosts 2>/dev/null || warn "Export host-configuratie gedeeltelijk mislukt"
  ALLOK=1; : > "$RMNT/.hsi-verified"
  for v in "${VMS[@]}"; do
    f="$(find "$RMNT" -name "vzdump-qemu-$v-*.zst" -newer "$REF" 2>/dev/null | sort | tail -1)"
    if [ -z "$f" ]; then bad "geen NIEUW archief voor VM $v gevonden op $RMNT"; ALLOK=0; continue; fi
    if zstd -t -q "$f"; then ok "archief leesbaar: $(basename "$f")"; echo "$f" >> "$RMNT/.hsi-verified"; else bad "archief BESCHADIGD: $f"; ALLOK=0; fi
  done
  { echo "back-up $ts"; cat "$RMNT/.hsi-verified"; df -h "$RMNT" | tail -1; } > "$RMNT/LAATSTE-BACKUP.txt"; rm -f "$RMNT/.hsi-verified" "$REF"
  # opruimen: nooit standaard
  for v in "${VMS[@]}"; do
    if [ "$ALLOK" = 1 ] && [ "$PRUNE" = 1 ]; then "$PVESM_BIN" prune-backups "$STORE" --vmid "$v" --keep-last "$KEEP" --dry-run 2>&1 | sed 's/^/  [opruimen-dry-run] /' || true
      run "$PVESM_BIN" prune-backups "$STORE" --vmid "$v" --keep-last "$KEEP"
    else "$PVESM_BIN" prune-backups "$STORE" --vmid "$v" --keep-last 2 --dry-run 2>&1 | sed 's/^/  [zou-opruimen (NIET uitgevoerd)] /' || true; fi
  done
  [ "$PRUNE" = 1 ] && [ "$ALLOK" = 1 ] || log "Oude back-ups zijn NIET opgeruimd (standaard; of verificatie niet volledig geslaagd). Opruimen: opnieuw met --prune --keep-last N."
  [ "$ALLOK" = 1 ] && ok "Klaar. Eelco: ontkoppel de schijf (umount $RMNT) en maak hem pas daarna los." || bad "Niet alle archieven zijn geverifieerd: schijf NIET als goede back-up beschouwen."
fi
summary
