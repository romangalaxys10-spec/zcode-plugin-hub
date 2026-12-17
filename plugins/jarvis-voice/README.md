# Jarvis Voice

Spoken AntiGem Jarvis updates on macOS: `say`, no microphone.

> **Attribution**: inspired by AntiGem Jarvis
> ([SantoshKurmi/antigem](https://github.com/SantoshKurmi/antigem), GPLv3).
> Voice output only. Independent Python implementation.

## Why

jarvis-tasks already tracks done / failed / needs-approval. This plugin says it out loud. AntiGem's wake word and speech-to-text stay on the phone.

## How it works

| Piece | What it does |
|-------|--------------|
| CLI | `speak`, `tasks`, `on`, `off`, `status` |
| Engine | macOS `say` |
| Off switch | `~/.zcode/jarvis-voice/off` |

## Install

Already in the workspace plugins folder. Restart ZCode or Plugin Marketplace → Get.

## Try it

```
/jarvis-voice tests are green
/jarvis-voice tasks
/jarvis-voice off
```

## Requirements

macOS. `say` is preinstalled.

## Limits

No wake word. No speech-to-text. No Feishu. Linux: not supported.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT. See LICENSE.
