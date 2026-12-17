---
description: Start the read-only live desk (watch sessions and token usage in a browser)
allowed-tools: Bash, Read
argument-hint: [--port N]
---
Run `python3 "${CLAUDE_PLUGIN_ROOT:-.}/skills/live-desk/scripts/live_desk.py" $ARGUMENTS`
in the background and give the user the printed http://127.0.0.1 link.
Remind them: the secret in the link is the key, and Ctrl+C (or killing the
process) stops the desk. The desk blocks its terminal; background it.
