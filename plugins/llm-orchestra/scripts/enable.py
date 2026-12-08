#!/usr/bin/env python3
"""Enable llm-orchestra@dev-default-b3eaece1 in ZCode config.json.

ZCode's zn hook blocks the agent from editing plugin settings.
Run this yourself in Terminal, then open a NEW ZCode chat.
"""
from __future__ import annotations

import json
import pathlib
import shutil
import sys

KEY = "llm-orchestra@dev-default-b3eaece1"
CONFIG = pathlib.Path.home() / ".zcode" / "cli" / "config.json"
PLUGIN = pathlib.Path.home() / ".zcode" / "workspace" / "default" / "plugins" / "llm-orchestra"


def main() -> int:
    if not CONFIG.exists():
        print(f"missing {CONFIG}")
        return 1
    if not (PLUGIN / ".zcode-plugin" / "plugin.json").exists():
        print(f"missing plugin at {PLUGIN}")
        print("re-run the copy/sync step first")
        return 1

    raw = CONFIG.read_text()
    data = json.loads(raw)
    enabled = data.setdefault("plugins", {}).setdefault("enabledPlugins", {})
    if enabled.get(KEY) is True:
        print(f"already enabled: {KEY}")
        return 0

    backup = CONFIG.with_suffix(".json.bak-llm-orchestra")
    shutil.copy2(CONFIG, backup)
    enabled[KEY] = True
    CONFIG.write_text(json.dumps(data, indent=2) + "\n")
    print(f"enabled {KEY}")
    print(f"backup {backup}")
    print("open a NEW ZCode chat (or fully quit and reopen ZCode)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
