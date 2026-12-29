"""Read a bounded local snapshot. No network or service calls."""
import json
from datetime import datetime, timedelta, timezone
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

ADVICE_SNAPSHOT = Path("/share/energiehuis_energy_agent/beta-adviezen.json")
ADVICE_MAX_AGE = timedelta(hours=2)
ADVICE_FIELDS = ("id", "channel", "tone", "title", "text", "action", "basis", "validUntil")

def _moment(value):
    moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if moment.tzinfo is None:
        raise ValueError("timezone missing")
    return moment

def read_advice_snapshot(path=ADVICE_SNAPSHOT, now=None):
    """Alleen geldige adviezen; een bestand van een gestopte app telt niet mee."""
    now = now or datetime.now(timezone.utc)
    with path.open("rb") as f:
        raw = f.read(32769)
    if len(raw) > 32768:
        raise ValueError("snapshot too large")
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("schema") != 1 or not isinstance(data.get("advice"), list):
        raise ValueError("invalid snapshot")
    if now - _moment(data.get("asOf")) > ADVICE_MAX_AGE:
        raise ValueError("snapshot too old")
    advice = []
    for item in data["advice"][:8]:
        if not isinstance(item, dict):
            raise ValueError("invalid snapshot")
        if _moment(item.get("validUntil")) > now:
            advice.append({key: item.get(key) for key in ADVICE_FIELDS})
    practice = data.get("practice")
    return {"as_of": data["asOf"], "practice": practice if isinstance(practice, dict) else {}, "advice": advice}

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
