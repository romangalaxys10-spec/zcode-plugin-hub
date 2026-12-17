---
name: skydive
description: Full end-to-end Open Skydive desktop control from ZCode. Use when the user wants to observe the screen, find a UI element or icon, ask a question about what is on screen, annotate, or perform a desktop action (click, type, key, scroll, drag) with an approval gate. Wraps Valen-Team/open-skydive MCP. Only control machines you own or are authorized to drive. Live clicks need the desktop bridge; standalone mode is observe / locate / decide / dry-run.
---

# Open Skydive in ZCode

Wraps [Valen-Team/open-skydive](https://github.com/Valen-Team/open-skydive)
(Apache-2.0), an independent open-source alternative to OpenAI Skydive. Six MCP
tools: observe, locate, decide, annotate, act, stop. Local OCR optional
(Tesseract). Valen-Decision is a free hosted API by default; screenshots go to
`api.valen-team.workers.dev` unless you point `VALEN_API_URL` at a local model.

## First run

```
/skydive-setup
```

Then `/skydive` (doctor). Green `READY` before promising clicks.

## Tools (already on this session if MCP loaded)

| Tool | Use for | Notes |
|------|---------|-------|
| `skydive_observe` | Screenshot of the primary display (or `image_path` / `image_url`), optional Tesseract OCR | Works standalone; macOS needs Screen Recording |
| `skydive_locate` | Find a UI element / icon / button by description; returns 0..1000 bbox + confidence | Sends the image to Valen-Decision |
| `skydive_decide` | 1-8 typed questions (`predicate`, `choice`, `score`, `bbox`) in one pass | Same privacy as locate |
| `skydive_annotate` | Click-through overlays: mark, arrow, draw, clear | Dry-run standalone; live when the desktop bridge is up |
| `skydive_act` | click / doubleClick / rightClick / move / drag / scroll / type / key / wait, or a natural English/Chinese `command` | **Dry-run by default.** `live: true` only with the desktop bridge |
| `skydive_stop` | Cancel pending requests; stop the desktop task; clear overlays | Esc-equivalent |

## Workflow

1. Doctor. Fix FIX rows.
2. `skydive_observe` (`include_ocr: true` when hunting a label).
3. `skydive_locate` the element, or `skydive_decide` if the question is yes/no / choice / score.
4. Propose the action in chat (what will be clicked/typed). Wait for the user's yes unless they already said "go, live".
5. `skydive_act` with `live: true` only when the desktop bridge is up. Otherwise report the dry-run plan.
6. Re-observe to confirm. Stop when done.

## Live desktop bridge (real clicks)

```bash
export SKYDIVE_MCP_PORT=8766
export SKYDIVE_MCP_TOKEN="$(openssl rand -hex 32)"
cd "$SKYDIVE_HOME" && npm install && npm start
```

In the app: **Annotate desktop** or **Control desktop**, pick an area. Keep
**Guide only** on for annotations. Turn it off + **Find labels with local OCR**
to click text labels. Pass the same port/token to the MCP server (the launcher
forwards the environment). Bridge binds 127.0.0.1, Bearer required.

macOS: grant **Accessibility** and **Screen Recording** to the terminal/app
that hosts ZCode and to Open Skydive. Double-Esc exits desktop control. Moving
the pointer pauses.

## Hard rules

- Only drive machines the user owns or is authorized to control.
- Never `live: true` on a payment, sudo, password, or delete step without the
  user's explicit yes in this session.
- Redact anything sensitive the screenshot happens to show before quoting it.
- Do not invent OCR text or coordinates; use the tool result or say it failed.
- If Valen is unreachable, say so; do not fake a bbox.

## Privacy

Standalone observe is local (`screencapture` / ImageMagick / scrot). Locate,
decide, and any vision call send the image and prompt to the configured Valen
endpoint (default hosted, no key). Point `VALEN_API_URL` at a local ONNX / GGUF
/ vLLM server for private material. Dual mode also shares transcripts with
Valen. Close private windows first.
