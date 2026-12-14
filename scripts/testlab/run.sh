#!/usr/bin/env bash
# Start de isolatieproef van de Quality Agent op een wegwerp-testworker (zie docs/agents/testlab/HANDLEIDING.md).
# Gebruik: scripts/testlab/run.sh <docker|podman> <image@sha256:digest> <daemon-id of hostname> --dedicated [uitvoermap]
# <daemon-id>: `podman info`/`docker info` ID, Name of (podman) hostname van de TestLab-worker (pin, verplicht).
# --dedicated: JIJ verklaart dat deze worker exclusief voor de TestLab is (geen productiecontainers, geen gedeelde daemon).
# Alleen fictieve gegevens. Raakt niets buiten de uitvoermap en containers met het eigen label.
set -euo pipefail
runtime="${1:?runtime (docker of podman)}"; image="${2:?image@sha256:digest}"; daemon="${3:?daemon-id (pin)}"; [[ "${4:-}" == "--dedicated" ]] || { echo "Geef --dedicated op als je bevestigt dat dit een exclusieve TestLab-worker is." >&2; exit 3; }; out="${5:-$HOME/quality-isolation-proof-$(date +%Y%m%d-%H%M%S)}"
[[ "$image" =~ @sha256:[0-9a-f]{64}$ ]] || { echo "Image moet op digest staan (naam@sha256:...)." >&2; exit 3; }
[[ "$(id -u)" != "0" ]] || { echo "Draai dit niet als root; gebruik de aparte testgebruiker zonder sudo." >&2; exit 3; }
command -v node >/dev/null || { echo "Node (22 of nieuwer) ontbreekt op de testworker." >&2; exit 3; }
node -e 'process.exit(Number(process.versions.node.split(".")[0])>=22?0:1)' || { echo "Node 22 of nieuwer vereist." >&2; exit 3; }
"$runtime" image inspect "$image" >/dev/null 2>&1 || { echo "Image ontbreekt lokaal. Haal het eenmalig op: $runtime pull $image" >&2; exit 3; }
here="$(cd "$(dirname "$0")" && pwd)"; mkdir -p "$out"
cat >"$out/config.json" <<JSON
{"isolation":{"provider":"container","runtime":"$runtime","image":"$image","cpus":2,"memoryMb":512,"pids":128,"diskMb":256,"user":"1000:1000"},"testlabDaemonId":"$daemon","testlabDedicated":true}
JSON
# Schone omgeving: geen tokens of sessiegeheimen van de beheerder in dit proces.
exec env -i PATH="$PATH" HOME="$HOME" XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-}" DOCKER_HOST="${DOCKER_HOST:-}" \
  node "$here/isolation-proof.cjs" --config="$out/config.json" --out="$out" --i-am-on-a-disposable-testlab
