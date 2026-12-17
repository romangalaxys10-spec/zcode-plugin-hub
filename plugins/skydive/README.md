# Open Skydive for ZCode

Full end-to-end desktop control from ZCode, wrapping
[Valen-Team/open-skydive](https://github.com/Valen-Team/open-skydive) (Apache-2.0),
an independent open-source alternative to OpenAI Skydive. Speak or type a request;
the agent observes the screen, finds the element (Valen-Decision, free hosted API
or local model), and acts through a click-approval gate. Local OCR optional.
**Not affiliated with OpenAI.**

## What you get

| Tool | What it does |
|------|--------------|
| `skydive_observe` | Primary display screenshot (or an image you pass), optional Tesseract OCR |
| `skydive_locate` | Find any UI element / icon / button by description; 0..1000 bbox + confidence |
| `skydive_decide` | 1-8 typed questions about the screen in one forward pass |
| `skydive_annotate` | Live click-through overlays (mark / arrow / draw / clear) |
| `skydive_act` | click / type / key / scroll / drag / wait, or a natural EN/ZH command; dry-run by default |
| `skydive_stop` | Cancel, stop the desktop task, clear overlays |

Standalone (no Electron) already does observe / locate / decide / dry-run act.
Live annotations and real clicks need the desktop bridge.

## Install

1. Clone or download this repo to a folder.
2. In ZCode: **Plugin Marketplace → Add → Add Plugin Marketplace**, paste that folder path.
3. Install *Open Skydive*, restart ZCode so the MCP server starts.
4. Run `/skydive-setup` (clones the engine to `~/.zcode/skydive/open-skydive` if missing, installs runtime deps).
5. Run `/skydive` for the doctor.

macOS: grant **Accessibility** and **Screen Recording** to the app that hosts ZCode.
Linux X11: `import` (ImageMagick) or `scrot`. Optional: `brew install tesseract`.

## Try it

```
/skydive
```

Then in chat: *observe the screen and tell me what app is focused*. Then
*locate the search box*. Then, only after you say go: *click it (live)*.

## Live desktop (real clicks)

```bash
export SKYDIVE_MCP_PORT=8766
export SKYDIVE_MCP_TOKEN="$(openssl rand -hex 32)"
cd ~/.zcode/skydive/open-skydive && npm install && npm start
```

Keep **Guide only** on for annotations. Turn it off + **Find labels with local
OCR** to click labels. Bridge is 127.0.0.1 + Bearer. Double-Esc exits. Moving
the pointer pauses.

## Privacy

`observe` is local. `locate` and `decide` send the image to the configured Valen
endpoint (default `https://api.valen-team.workers.dev`, free, no key). For
private screens, set `VALEN_API_URL` to a local ONNX / GGUF / vLLM server.
Close private windows first. Vision providers receive screenshots, instructions,
transcript fragments and recent actions.

## Requirements

- Node.js >= 22.12
- macOS: Screen Recording + Accessibility
- Optional: Tesseract (`brew install tesseract`), Electron for live desktop

## License

MIT for this wrapper. Open Skydive is Apache-2.0, (c) Valen Team. This plugin
only clones, configures, and speaks MCP to it. Not affiliated with OpenAI.

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>
