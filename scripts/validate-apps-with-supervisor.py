#!/usr/bin/env python3
"""Valideert de apps van een repository met de ECHTE Home Assistant Supervisor-code (SCHEMA_APP_CONFIG, SCHEMA_REPOSITORY_CONFIG) en dezelfde zoekregel (**/config.*).
Voorbereiding (eenmalig, buiten deze repository): git clone --depth 1 https://github.com/home-assistant/supervisor.git <map>; Python 3.14 venv; pip install -r <map>/requirements.txt
Gebruik: SUPERVISOR_SRC=<map> <venv>/bin/python scripts/validate-apps-with-supervisor.py <repository-map>"""
import sys, json, pathlib
import os
sys.path.insert(0, os.environ["SUPERVISOR_SRC"])
import voluptuous as vol
from voluptuous.humanize import humanize_error
from supervisor.apps.validate import SCHEMA_APP_CONFIG
from supervisor.utils.yaml import read_yaml_file
from supervisor.store.validate import SCHEMA_REPOSITORY_CONFIG
from supervisor.const import FILE_SUFFIX_CONFIGURATION
root = pathlib.Path(sys.argv[1])
print("repository:", root)
for name in ("repository.yaml","repository.yml","repository.json"):
    f = root/name
    if f.exists():
        try: print(" repository-bestand", name, "OK ->", dict(SCHEMA_REPOSITORY_CONFIG(read_yaml_file(f))))
        except Exception as e: print(" repository-bestand", name, "FOUT:", e)
apps = [p for p in root.glob("**/config.*") if not [x for x in p.parts if x.startswith(".") or x == "rootfs"] and p.suffix in FILE_SUFFIX_CONFIGURATION]
for p in sorted(apps):
    rel = p.relative_to(root)
    try:
        if p.suffix == ".json": raw = json.loads(p.read_text())
        else: raw = read_yaml_file(p)
    except Exception as e:
        print(f" {rel}: NIET LEESBAAR ->", str(e).splitlines()[0][:160]); continue
    try:
        app = SCHEMA_APP_CONFIG(raw)
        print(f" {rel}: GELDIG  slug={app['slug']} versie={app['version']}")
    except vol.Invalid as ex:
        print(f" {rel}: ONGELDIG ->", humanize_error(raw, ex)[:300])
