"""Expose the local snapshot to the authenticated HA frontend."""
from datetime import timedelta
import logging
from homeassistant.components.sensor import SensorEntity
from .bridge import read_advice_snapshot, read_boiler_snapshot, read_floor_snapshot, read_price_snapshot, read_snapshot, read_standby_snapshot, read_year_snapshot

_LOGGER = logging.getLogger(__name__)
SCAN_INTERVAL = timedelta(seconds=30)

# sleutel in het bestand, naam, eenheid, soort. Geen state_class: een schatting kan later worden bijgesteld en hoort niet in het energiedashboard.
FLOOR_SENSORS = (
    ("badkamervloer_vandaag", "badkamervloer vandaag", "kWh", "energy"),
    ("badkamervloer_gisteren", "badkamervloer gisteren", "kWh", "energy"),
    ("badkamervloer_gemiddeld", "badkamervloer gemiddeld", "kWh", "energy"),
    ("badkamervloer_maand", "badkamervloer maand", "kWh", "energy"),
    ("badkamervloer_kosten_vandaag", "badkamervloer kosten vandaag", "EUR", "monetary"),
    ("badkamervloer_kosten_gisteren", "badkamervloer kosten gisteren", "EUR", "monetary"),
    ("badkamervloer_kosten_gemiddeld", "badkamervloer kosten gemiddeld", "EUR", "monetary"),
    ("badkamervloer_kosten_maand", "badkamervloer kosten maand", "EUR", "monetary"),
    ("praktijk_verwarming_vandaag", "praktijk verwarming vandaag", "kWh", "energy"),
    ("praktijk_warm_verwarmd_24u", "praktijk warm verwarmd 24u", "h", "duration"),
)

# sleutel in het bestand, naam, eenheid, soort, pictogram. Geen state_class: het is een deel van het bestaande gasverbruik.
BOILER_SENSORS = (
    ("cv_gas_vandaag", "cv gas vandaag", "m³", "gas", "mdi:water-boiler"),
    ("cv_gas_gisteren", "cv gas gisteren", "m³", "gas", "mdi:water-boiler"),
    ("cv_gas_gemiddeld", "cv gas gemiddeld", "m³", "gas", "mdi:water-boiler"),
    ("douches_vandaag", "douches vandaag", None, None, "mdi:shower-head"),
    ("douches_gisteren", "douches gisteren", None, None, "mdi:shower-head"),
)

async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([EnergyAgentSensor(), EnergyAgentYearSensor(), EnergyAgentAdviceSensor(), EnergyAgentPriceSensor(), *(EnergyAgentFloorSensor(*item) for item in FLOOR_SENSORS), *(EnergyAgentBoilerSensor(*item) for item in BOILER_SENSORS), EnergyAgentStandbySensor()], True)

class EnergyAgentSensor(SensorEntity):
    _attr_name = "Energiehuis Energy Agent"
    _attr_unique_id = "energiehuis_energy_agent_snapshot"
    _attr_icon = "mdi:lightning-bolt"
    _attr_should_poll = True
    _unrecorded_attributes = frozenset({"snapshot"})
    _attr_available = False

    async def async_update(self):
        try:
            data = await self.hass.async_add_executor_job(read_snapshot)
        except (OSError, ValueError, UnicodeError):
            self._attr_available = False
            self._attr_extra_state_attributes = {}
            return
        self._attr_available = True
        self._attr_native_value = str(data["agent"].get("status", "unknown"))
        self._attr_extra_state_attributes = {"snapshot": data}


class EnergyAgentYearSensor(SensorEntity):
    """Jaarvergelijking van de Beta (optioneel; zonder bestand is de sensor niet beschikbaar)."""
    _attr_name = "Energiehuis Energy Agent jaarvergelijking"
    _attr_unique_id = "energiehuis_energy_agent_year_comparison"
    _attr_icon = "mdi:calendar-compare"
    _attr_should_poll = True
    _unrecorded_attributes = frozenset({"line", "items"})
    _attr_available = False

    async def async_update(self):
        try:
            data = await self.hass.async_add_executor_job(read_year_snapshot)
        except (OSError, ValueError, UnicodeError):
            self._attr_available = False
            self._attr_extra_state_attributes = {}
            return
        self._attr_available = True
        self._attr_native_value = str(data.get("status"))
        self._attr_extra_state_attributes = {
            "line": str(data.get("line", ""))[:600],
            "as_of": data.get("asOf"),
            "items": data.get("items", [])[:24],
        }


class EnergyAgentAdviceSensor(SensorEntity):
    """Adviezen van de Beta (optioneel; zonder recent bestand is de sensor niet beschikbaar)."""
    _attr_name = "Energiehuis Energy Agent adviezen"
    _attr_unique_id = "energiehuis_energy_agent_advice"
    _attr_icon = "mdi:lightbulb-on-outline"
    _attr_should_poll = True
    _unrecorded_attributes = frozenset({"advice", "practice", "as_of"})
    _attr_available = False

    async def async_update(self):
        try:
            data = await self.hass.async_add_executor_job(read_advice_snapshot)
        except (OSError, ValueError, UnicodeError):
            self._attr_available = False
            self._attr_extra_state_attributes = {}
            return
        self._attr_available = True
        self._attr_native_value = len(data["advice"])
        self._attr_extra_state_attributes = data


class EnergyAgentPriceSensor(SensorEntity):
    """Verwachte uurprijzen van de Beta (optioneel; zonder recent bestand is de sensor niet beschikbaar)."""
    _attr_name = "Energiehuis Energy Agent prijsverwachting"
    _attr_unique_id = "energiehuis_energy_agent_price_forecast"
    _attr_icon = "mdi:chart-timeline-variant"
    _attr_should_poll = True
    _unrecorded_attributes = frozenset({"hours", "accuracy", "method", "as_of"})
    _attr_available = False

    async def async_update(self):
        try:
            data = await self.hass.async_add_executor_job(read_price_snapshot)
        except (OSError, ValueError, UnicodeError):
            self._attr_available = False
            self._attr_extra_state_attributes = {}
            return
        self._attr_available = True
        self._attr_native_value = len(data["hours"])
        self._attr_extra_state_attributes = data


class EnergyAgentFloorSensor(SensorEntity):
    """Vloerverwarming uit de Beta (optioneel). Te weinig gegevens is onbekend, nooit 0."""
    _attr_should_poll = True
    _attr_available = False
    _attr_suggested_display_precision = 2

    def __init__(self, key, name, unit, device_class):
        self._key = key
        self._attr_name = f"Energiehuis Energy Agent {name}"
        self._attr_unique_id = f"energiehuis_energy_agent_{key}"
        self._attr_icon = "mdi:heating-coil"
        self._attr_native_unit_of_measurement = unit
        self._attr_device_class = device_class

    async def async_update(self):
        try:
            data = await self.hass.async_add_executor_job(read_floor_snapshot)
            item = data["values"][self._key]
        except (OSError, ValueError, UnicodeError, KeyError):
            self._attr_available = False
            self._attr_extra_state_attributes = {}
            return
        practice = self._key.startswith("praktijk")
        self._attr_available = True
        self._attr_native_value = item["value"]
        self._attr_extra_state_attributes = {
            **{key: value for key, value in item.items() if key != "value"},
            "status": data["practice_status" if practice else "status"],
            "label": "schatting",
            "waarvan": "praktijk" if practice else "huis zonder praktijk",
            "bijgewerkt": data["as_of"],
        }


class EnergyAgentBoilerSensor(SensorEntity):
    """Cv-ketel en aantal douches uit de Beta (optioneel). Ontbrekend is onbekend, nooit 0."""
    _attr_should_poll = True
    _attr_available = False

    def __init__(self, key, name, unit, device_class, icon):
        self._key = key
        self._attr_name = f"Energiehuis Energy Agent {name}"
        self._attr_unique_id = f"energiehuis_energy_agent_{key}"
        self._attr_icon = icon
        self._attr_native_unit_of_measurement = unit
        self._attr_device_class = device_class
        self._attr_suggested_display_precision = 2 if unit else 0

    async def async_update(self):
        try:
            data = await self.hass.async_add_executor_job(read_boiler_snapshot)
            item = data["values"][self._key]
        except (OSError, ValueError, UnicodeError, KeyError):
            self._attr_available = False
            self._attr_extra_state_attributes = {}
            return
        self._attr_available = True
        self._attr_native_value = item["value"]
        self._attr_extra_state_attributes = {
            **{key: value for key, value in item.items() if key != "value"},
            "label": "schatting",
            "bijgewerkt": data["as_of"],
        }


class EnergyAgentStandbySensor(SensorEntity):
    """Sluipverbruik uit de Beta (optioneel). Geen state_class: het is een schatting. Te weinig nachten is onbekend, nooit 0."""
    _attr_name = "Energiehuis Energy Agent sluipverbruik"
    _attr_unique_id = "energiehuis_energy_agent_sluipverbruik"
    _attr_icon = "mdi:power-sleep"
    _attr_native_unit_of_measurement = "W"
    _attr_device_class = "power"
    _attr_suggested_display_precision = 0
    _attr_should_poll = True
    _unrecorded_attributes = frozenset({"weken"})
    _attr_available = False

    async def async_update(self):
        try:
            data = await self.hass.async_add_executor_job(read_standby_snapshot)
        except (OSError, ValueError, UnicodeError):
            self._attr_available = False
            self._attr_extra_state_attributes = {}
            return
        self._attr_available = True
        self._attr_native_value = data["value"]
        self._attr_extra_state_attributes = {
            **{key: value for key, value in data.items() if key not in ("value", "as_of")},
            "label": "schatting",
            "bijgewerkt": data["as_of"],
        }
