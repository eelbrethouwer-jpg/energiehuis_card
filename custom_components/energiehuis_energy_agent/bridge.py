"""Read a bounded local snapshot. No network or service calls."""
import json
from pathlib import Path

SNAPSHOT = Path("/share/energiehuis_energy_agent/status.json")

def read_snapshot(path=SNAPSHOT):
    with path.open("rb") as f:
        raw = f.read(65537)
    if len(raw) > 65536:
        raise ValueError("snapshot too large")
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("schema") != 1:
        raise ValueError("invalid snapshot")
    agent, latest = data.get("agent"), data.get("latest")
    if not isinstance(agent, dict) or not isinstance(latest, dict):
        raise ValueError("invalid snapshot")
    return data
