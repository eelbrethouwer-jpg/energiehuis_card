"""Read a bounded local snapshot. No network or service calls."""
import json
from pathlib import Path

SNAPSHOT = Path("/share/energiehuis_energy_agent/status.json")

YEAR_SNAPSHOT = Path("/share/energiehuis_energy_agent/beta-jaarvergelijking.json")

def read_year_snapshot(path=YEAR_SNAPSHOT):
    with path.open("rb") as f:
        raw = f.read(32769)
    if len(raw) > 32768:
        raise ValueError("snapshot too large")
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("schema") != 1 or data.get("status") not in ("ok", "insufficient", "none"):
        raise ValueError("invalid snapshot")
    return data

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
