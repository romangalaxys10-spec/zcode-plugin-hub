#!/usr/bin/env python3
"""Enable swarmstorm@dev-default-b3eaece1 in ZCode config.json."""
from __future__ import annotations

import json
import pathlib
import shutil
import sys

KEY = "swarmstorm@dev-default-b3eaece1"
CONFIG = pathlib.Path.home() / ".zcode" / "cli" / "config.json"
PLUGIN = pathlib.Path.home() / ".zcode" / "workspace" / "default" / "plugins" / "swarmstorm"


def main() -> int:
    if not CONFIG.exists():
        print(f"missing {CONFIG}")
        return 1
    if not (PLUGIN / ".zcode-plugin" / "plugin.json").exists():
        print(f"missing plugin at {PLUGIN}")
        return 1
    raw = CONFIG.read_text()
    data = json.loads(raw)
    enabled = data.setdefault("plugins", {}).setdefault("enabledPlugins", {})
    if enabled.get(KEY) is True:
        print(f"already enabled: {KEY}")
        return 0
    backup = CONFIG.with_suffix(".json.bak-swarmstorm")
    shutil.copy2(CONFIG, backup)
    enabled[KEY] = True
    CONFIG.write_text(json.dumps(data, indent=2) + "\n")
    print(f"enabled {KEY}")
    print(f"backup {backup}")
    print("open a NEW ZCode chat")
    return 0


if __name__ == "__main__":
    sys.exit(main())
