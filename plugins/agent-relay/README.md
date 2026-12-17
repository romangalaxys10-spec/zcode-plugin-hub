# Agent Relay

Detect the four AntiGem coding agents on this machine and relay a one-shot prompt to three of them.

> **Attribution**: CLI paths and protocols follow AntiGem's agent bridge
> ([SantoshKurmi/antigem](https://github.com/SantoshKurmi/antigem), GPLv3).
> This plugin is an independent Python implementation, not a copy of AntiGem's Go bridge.

## Why

You already have `claude`, `codex`, `opencode`, and `agy` installed, but finding which one lives where, what version it is, and how to feed it a prompt is manual work. AntiGem ships a locator and per-agent service for this. This plugin ports the locator and the one-shot ask to ZCode, so you can get a second opinion from another coding agent in one command, without guessing flags.

## How it works

| Piece | What it does |
|-------|--------------|
| Locator | Same candidate paths as AntiGem's `AgentLocator.swift`: env var, well-known home paths, then PATH |
| `detect` | JSON array of `{agent, path, version_or_null}` for claude, codex, opencode, agy |
| `ask` | One-shot: `claude -p PROMPT --output-format json`, `codex exec PROMPT` (falls back to `codex-fast`), `opencode run PROMPT` |
| `run` | Passthrough of raw args after `--` for advanced use |
| Skill | Detect first, snapshot with checkpoints before another agent edits files, never ship secrets in the prompt |

Honest limit: Antigravity chat in AntiGem runs over the hub gRPC service. This plugin can only detect `agy` and print its version. `ask` for antigravity says so and exits 2.

## Install

Option A, self-installable marketplace:

1. This folder is already under `~/.zcode/workspace/default/plugins/agent-relay`.
2. Plugin Marketplace, Add, Add Plugin Marketplace, paste that folder path, Install.

Option B, manual: copy the folder into your ZCode `plugins/` directory.

## Try it

```bash
/agent-relay detect
/agent-relay ask --agent claude --prompt "Explain the entry point of this repo"
```

Expected: a JSON list of the four agents with paths and versions, then the answer text from claude (raw stdout if the JSON envelope fails to parse).

## Requirements

- Python 3 (stdlib only)
- At least one of the agent CLIs installed. Any of `CLAUDE_BIN`, `CODEX_BIN`, `OPENCODE_BIN`, `AGY_BIN` can point at a custom install.

## Limits

- One child process per call. No sessions, no streaming, no resume.
- `agy --version` may fail on some builds. The script records null and moves on.
- The relay prompt is not secret-safe by construction. It is your job to keep keys out of it.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT. See LICENSE.
