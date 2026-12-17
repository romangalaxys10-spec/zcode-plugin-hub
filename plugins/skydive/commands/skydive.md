---
description: Skydive doctor + how to use the six tools; run setup if not ready
allowed-tools: Read, Bash, Write
argument-hint: [setup | live | doctor]
---
Run the `skydive` skill. Empty args or `doctor`: run
`python3 "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.py"` and walk the FIX rows.

`setup`: bash `"${CLAUDE_PLUGIN_ROOT}/scripts/setup.sh"` (clone + npm install).

`live`: print the desktop-bridge launch steps and remind about macOS
Accessibility + Screen Recording. Do not start Electron unless the user asked.
