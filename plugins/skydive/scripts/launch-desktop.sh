#!/usr/bin/env bash
# Launch the Open Skydive desktop app with the MCP bridge enabled.
set -euo pipefail
ROOT="${SKYDIVE_HOME:-$HOME/.zcode/skydive/open-skydive}"
[ -f "$ROOT/package.json" ] || { echo "no skydive checkout at $ROOT"; exit 2; }
export SKYDIVE_MCP_PORT="${SKYDIVE_MCP_PORT:-8766}"
export SKYDIVE_MCP_TOKEN="${SKYDIVE_MCP_TOKEN:-$(openssl rand -hex 32)}"
mkdir -p "$HOME/.zcode/skydive"
printf '%s\n%s\n' "$SKYDIVE_MCP_PORT" "$SKYDIVE_MCP_TOKEN" > "$HOME/.zcode/skydive/bridge.env"
chmod 600 "$HOME/.zcode/skydive/bridge.env"
echo "bridge: 127.0.0.1:$SKYDIVE_MCP_PORT  token saved to ~/.zcode/skydive/bridge.env"
echo "grant macOS Accessibility + Screen Recording if prompted. Double-Esc exits. Moving the pointer pauses."
cd "$ROOT"
exec npm start
