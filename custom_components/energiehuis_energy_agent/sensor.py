"""Expose the local snapshot to the authenticated HA frontend."""
from datetime import timedelta
import logging
from homeassistant.components.sensor import SensorEntity
from .bridge import read_snapshot, read_year_snapshot

_LOGGER = logging.getLogger(__name__)
SCAN_INTERVAL = timedelta(seconds=30)

async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([EnergyAgentSensor(), EnergyAgentYearSensor()], True)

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
