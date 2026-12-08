# Stitch UI

Google Stitch UI design for ZCode: AntiGem's Stitch MCP preset.

> **Attribution**: AntiGem Stitch preset
> ([SantoshKurmi/antigem](https://github.com/SantoshKurmi/antigem), GPLv3).
> Not affiliated with Google. Endpoint `https://stitch.googleapis.com/mcp`.

## Why

AntiGem had a one-tap Stitch MCP. ZCode did not. This plugin registers that endpoint and tells the agent to stop if `STITCH_API_KEY` is missing.

## How it works

| Piece | What it does |
|-------|--------------|
| MCP | `https://stitch.googleapis.com/mcp` with `X-Goog-Api-Key: ${STITCH_API_KEY}` |
| Skill | Key check, one screen per request, save under `design/` |

## Install

Already in the workspace plugins folder. Set `STITCH_API_KEY` in your shell. Restart ZCode. Plugin Marketplace → Get if it is not on.

## Try it

```
/stitch-ui a login screen for a finance app, dark, mobile
```

Without a key you get setup instructions, not a fake design.

## Requirements

- `STITCH_API_KEY` in the environment (never in this repo)
- ZCode that expands `${VAR}` in plugin MCP headers, or add the server by hand in MCP settings

## Limits

No key storage. No image editing. If Google changes the endpoint, this plugin follows AntiGem's docs, not a private API.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT. See LICENSE.
