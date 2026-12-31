"""Read a bounded local snapshot. No network or service calls."""
import json
import math
from datetime import date, datetime, timedelta, timezone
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

PRICE_SNAPSHOT = Path("/share/energiehuis_energy_agent/beta-prijsverwachting.json")
PRICE_FIELDS = ("price", "low", "high")
ACCURACY_FIELDS = ("days", "maeEurKwh", "biasEurKwh")

def _number(value):
    """Een getal of None; nooit een verzonnen nul."""
    if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
        return value
    return None

def read_price_snapshot(path=PRICE_SNAPSHOT, now=None):
    """Alleen verwachte uren die nog niet voorbij zijn; een oud bestand telt niet mee."""
    now = now or datetime.now(timezone.utc)
    with path.open("rb") as f:
        raw = f.read(32769)
    if len(raw) > 32768:
        raise ValueError("snapshot too large")
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("schema") != 1 or not isinstance(data.get("hours"), list):
        raise ValueError("invalid snapshot")
    if now - _moment(data.get("asOf")) > ADVICE_MAX_AGE:
        raise ValueError("snapshot too old")
    hours = []
    for item in data["hours"][:120]:
        if not isinstance(item, dict) or _number(item.get("price")) is None:
            raise ValueError("invalid snapshot")
        if _moment(item.get("start")) + timedelta(hours=1) > now:
            hours.append({"start": item["start"], **{key: _number(item.get(key)) for key in PRICE_FIELDS}})
    accuracy = data.get("accuracy")
    accuracy = accuracy if isinstance(accuracy, dict) else {}
    return {
        "as_of": data["asOf"],
        "method": str(data.get("method") or "")[:40],
        "accuracy": {key: _number(accuracy.get(key)) for key in ACCURACY_FIELDS},
        "hours": hours,
    }

FLOOR_SNAPSHOT = Path("/share/energiehuis_energy_agent/beta-vloerverwarming.json")
FLOOR_STATUS = ("ok", "leert_nog", "geen_gegevens")
FLOOR_FIELDS = (
    "laag", "hoog", "gemeten_dagen", "verstreken_dagen", "dekking_procent", "praktijk_totaal",
    "gemeten_temperatuur", "ingestelde_temperatuur", "vanaf_graden_boven_instelling",
)

BOILER_SNAPSHOT = Path("/share/energiehuis_energy_agent/beta-cv-ketel.json")
BOILER_FIELDS = ("verwarming", "warm_water", "onduidelijk", "dekking_procent", "gemeten_dagen", "mogelijk")

def _read_values(path, now):
    """Bestand met losse waarden; een oud bestand of een bestand van gisteren telt niet mee."""
    now = now or datetime.now(timezone.utc)
    with path.open("rb") as f:
        raw = f.read(32769)
    if len(raw) > 32768:
        raise ValueError("snapshot too large")
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("schema") != 1 or not isinstance(data.get("values"), dict):
        raise ValueError("invalid snapshot")
    if not all(isinstance(item, dict) for item in data["values"].values()):
        raise ValueError("invalid snapshot")
    if now - _moment(data.get("asOf")) > ADVICE_MAX_AGE or now >= _moment(data.get("validUntil")):
        raise ValueError("snapshot too old")
    return data

def _pick(item, fields):
    return {"value": _number(item.get("value")), **{f: _number(item[f]) for f in fields if f in item}}

def read_boiler_snapshot(path=BOILER_SNAPSHOT, now=None):
    """Cv-ketel en aantal douches; alleen bekende velden, dus nooit tijden."""
    data = _read_values(path, now)
    values = {}
    for key, item in data["values"].items():
        if item.get("status") not in FLOOR_STATUS:
            raise ValueError("invalid snapshot")
        values[key] = {**_pick(item, BOILER_FIELDS), "status": item["status"]}
    return {"as_of": data["asOf"], "values": values}

def read_floor_snapshot(path=FLOOR_SNAPSHOT, now=None):
    """Vloerverwarming."""
    data = _read_values(path, now)
    if data.get("status") not in FLOOR_STATUS or data.get("practiceStatus") not in FLOOR_STATUS:
        raise ValueError("invalid snapshot")
    values = {key: _pick(item, FLOOR_FIELDS) for key, item in data["values"].items()}
    return {"as_of": data["asOf"], "status": data["status"], "practice_status": data["practiceStatus"], "values": values}

STANDBY_SNAPSHOT = Path("/share/energiehuis_energy_agent/beta-sluipverbruik.json")
STANDBY_STATUS = ("leert_nog", "geen_gegevens", "normaal", "gestegen")
STANDBY_PRACTICE = ("afgetrokken", "niet_afgetrokken", "onbekend")

def read_standby_snapshot(path=STANDBY_SNAPSHOT, now=None):
    """Sluipverbruik in watt; alleen bekende velden, hooguit acht weken."""
    now = now or datetime.now(timezone.utc)
    with path.open("rb") as f:
        raw = f.read(32769)
    if len(raw) > 32768:
        raise ValueError("snapshot too large")
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("schema") != 1 or not isinstance(data.get("weken"), list):
        raise ValueError("invalid snapshot")
    if data.get("status") not in STANDBY_STATUS or data.get("praktijk") not in STANDBY_PRACTICE:
        raise ValueError("invalid snapshot")
    value = _number(data.get("value"))
    if (value is None) != (data["status"] == "geen_gegevens"):
        raise ValueError("invalid snapshot")
    if now - _moment(data.get("asOf")) > ADVICE_MAX_AGE:
        raise ValueError("snapshot too old")
    weeks = []
    for week in data["weken"][-8:]:
        if not isinstance(week, dict):
            raise ValueError("invalid snapshot")
        weeks.append({
            "van": date.fromisoformat(str(week.get("van"))).isoformat(),
            "tot": date.fromisoformat(str(week.get("tot"))).isoformat(),
            "nachten": _number(week.get("nachten")),
            "watt": _number(week.get("watt")),
        })
    return {
        "as_of": data["asOf"],
        "value": value,
        "status": data["status"],
        "eerder": _number(data.get("eerder")),
        "nachten": _number(data.get("nachten")),
        "nachten_eerder": _number(data.get("nachten_eerder")),
        "praktijk": data["praktijk"],
        "weken": weeks,
    }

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
