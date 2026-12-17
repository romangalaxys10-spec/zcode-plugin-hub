---
description: One-shot Open Skydive setup (clone, install, doctor)
allowed-tools: Bash
---
Run bash `"${CLAUDE_PLUGIN_ROOT}/scripts/setup.sh"` then
`python3 "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.py"` and report READY or the FIX
rows. Do not start Electron unless the user asked for live desktop.
