"""Single local bridge entry."""
from homeassistant import config_entries
from . import PLATFORMS

class EnergiehuisConfigFlow(config_entries.ConfigFlow, domain="energiehuis_energy_agent"):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        await self.async_set_unique_id("energiehuis_energy_agent")
        self._abort_if_unique_id_configured()
        if user_input is not None:
            return self.async_create_entry(title="Energiehuis Energy Agent", data={})
        return self.async_show_form(step_id="user")
