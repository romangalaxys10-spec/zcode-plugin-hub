---
description: Check token promo window state and get the alert message
allowed-tools: Read, Bash
argument-hint: [setup]
---
Run the token-alarm skill. With "setup", walk the user through creating
~/.config/zcode-token-alarm/config.json (0600). Otherwise run
skills/token-alarm/scripts/window_check.py and report: window state, minutes
remaining, the loud banner, and the phone-bridge send command if configured.
