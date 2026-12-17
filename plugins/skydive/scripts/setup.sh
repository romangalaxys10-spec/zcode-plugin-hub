#!/usr/bin/env bash
# One-shot Open Skydive setup for ZCode.
set -euo pipefail
DEST="${SKYDIVE_HOME:-$HOME/.zcode/skydive/open-skydive}"
if [ ! -f "$DEST/desktop/mcp.mjs" ]; then
  mkdir -p "$(dirname "$DEST")"
  echo "[setup] cloning Valen-Team/open-skydive"
  git clone --depth 1 https://github.com/Valen-Team/open-skydive.git "$DEST"
fi
cd "$DEST"
echo "[setup] npm install --omit=dev"
npm install --omit=dev --no-audit --no-fund
echo "[setup] optional: brew install tesseract  (quoted-label OCR)"
command -v tesseract >/dev/null || echo "[setup] tesseract not found; brew install tesseract for OCR"
echo "[setup] done. MCP root: $DEST"
echo "[setup] live desktop (optional): npm install && npm start  (Electron; macOS: grant Accessibility + Screen Recording)"
