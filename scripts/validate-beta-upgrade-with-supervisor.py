"""Controleert met de echte Supervisor-code dat de opties van de VORIGE appversie geldig blijven voor het schema van de nieuwe versie (upgrade). Gebruik: SUPERVISOR_SRC=<map> python scripts/validate-beta-upgrade-with-supervisor.py <nieuwe config.yaml> <oude config.yaml>"""
import sys, subprocess, pathlib
import os
sys.path.insert(0, os.environ["SUPERVISOR_SRC"])
from unittest.mock import MagicMock
import voluptuous as vol
from supervisor.apps.validate import SCHEMA_APP_CONFIG
from supervisor.apps.options import AppOptions, UiOptions
from supervisor.utils.yaml import read_yaml_file
new = SCHEMA_APP_CONFIG(read_yaml_file(pathlib.Path(sys.argv[1])))
old = SCHEMA_APP_CONFIG(read_yaml_file(pathlib.Path(sys.argv[2])))
print("nieuwe versie:", new["version"], "| oude versie:", old["version"])
opts = AppOptions(MagicMock(), new["schema"], "t", "t")
# opties zoals Home Assistant ze na een installatie van de OUDE versie heeft bewaard (de standaardwaarden van de oude versie + een ingevuld token)
saved = dict(old["options"]); saved["ha_token"] = "synthetisch-token"
try:
    out = opts(saved); print("OPTIES VAN DE OUDE VERSIE GELDIG VOOR HET NIEUWE SCHEMA:", len(out), "opties; nieuwe opties staan op default/leeg:", [k for k in new["schema"] if k not in saved][:6])
except vol.Invalid as e: print("ONGELDIG NA UPGRADE:", e); sys.exit(1)
fresh = dict(new["options"]); fresh["ha_token"] = "synthisch"
opts(fresh); print("NIEUWE STANDAARDOPTIES GELDIG")
