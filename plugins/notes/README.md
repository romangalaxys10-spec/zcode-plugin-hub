# Notes

AntiGem Notes & To-dos for ZCode: the phone notepad, as files the agent can search and edit.

> **Attribution**: inspired by AntiGem Notes
> ([SantoshKurmi/antigem](https://github.com/SantoshKurmi/antigem), GPLv3).
> Independent Python implementation of the Note shape (`id`, `kind`, `items`, `pinned`).

## Why

prefs-memory is for standing instructions. This is the notepad: "eggs", "the deploy key lives in 1Password", "todo: renew the domain". AntiGem shipped a Notes MCP; ZCode had no equivalent.

## How it works

| Piece | What it does |
|-------|--------------|
| Store | `~/.zcode/notes/notes.jsonl` |
| CLI | stdlib `scripts/notes.py`: `add`, `list`, `get`, `update`, `delete`, `item add\|toggle\|rm` |
| Skill | Search first, then create. Todos tick in place. |

## Install

Already in `~/.zcode/workspace/default/plugins/notes`. Restart ZCode or Plugin Marketplace → Get. Also on GitHub after the next push.

## Try it

```
/notes add "wifi password location" --text "see 1Password"
/notes list --kind todo
```

## Requirements

Python 3 (stdlib only).

## Limits

No voice, no widget, no reminder notifications. Not encrypted.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT. See LICENSE.
