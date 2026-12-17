---
name: agent-relay
description: Use when you need to detect which AntiGem coding agent CLIs are installed (claude, codex, opencode, agy) on this machine, or relay a one-shot prompt to claude, codex, or opencode for a second opinion or a task ZCode should not do itself. Antigravity is detect-only.
---

# Agent Relay

Detect the four AntiGem coding agents and relay a one-shot prompt to three of them. The script is `scripts/relay.py`, stdlib only, no install.

The four agents and how each is used:

| Agent | CLI | What relay does |
|---|---|---|
| claude | `claude` | detect + `claude -p PROMPT --output-format json` |
| codex | `codex` (falls back to `codex-fast`) | detect + `codex exec PROMPT` |
| opencode | `opencode` | detect + `opencode run PROMPT` |
| agy (Antigravity) | `agy` | detect + version only |

Honest limit: Antigravity chat in AntiGem goes through the hub gRPC service, not the `agy` CLI. This plugin cannot drive it. `ask` and `run` for `agy` report that antigravity chat is not supported. Use `detect` to confirm the binary exists.

## Workflow

1. **Detect first. Never assume a CLI exists.**

   ```bash
   python3 scripts/relay.py detect
   ```

   It prints a JSON array of `{agent, path, version_or_null}` for all four. A `null` path means the binary is not found via env override, well-known paths, or PATH. Read the JSON before choosing an agent.

2. **Snapshot the project before another agent touches files.** Cross-reference the `checkpoints` plugin: run `/checkpoints snapshot --label before-relay` (or its `scripts/checkpoints.py snapshot`) in the project directory first. An unwatched agent editing a repo has no undo.

3. **Relay the prompt.** Pick an agent that `detect` reported. Use `ask` for one-shot questions:

   ```bash
   python3 scripts/relay.py ask --agent claude --prompt "Review the diff of src/foo.py and list risks" [--cwd /path/to/project] [--model M]
   python3 scripts/relay.py ask --agent codex --prompt "Explain the retry logic in bar.go" [--cwd DIR] [--timeout 180]
   python3 scripts/relay.py ask --agent opencode --prompt "Refactor the import block in main.py" [--cwd DIR]
   ```

   - `--cwd` sets the working directory the child sees. Default is the current directory.
   - `--timeout` is in seconds, default 120.
   - `--model` is forwarded to claude only.
   - claude output is parsed from the JSON envelope; if parsing fails, the raw stdout is printed instead.
   - Exit codes: 0 success, 2 missing binary, 3 child failure or timeout.

   For advanced use, pass raw args after `--`:

   ```bash
   python3 scripts/relay.py run --agent claude -- --resume last
   ```

4. **Never send secrets in the prompt.** No API keys, tokens, credentials, or private data. The prompt goes to another agent process. Assume nothing you type in `--prompt` stays private to ZCode. If a task needs a secret, reference where it lives and let the target agent read it from its own environment.

5. **Antigravity: detect only.** If the user asks for antigravity chat, say plainly that the hub gRPC path is out of scope for this plugin, show the `detect` result for `agy`, and suggest AntiGem or the phone app for chat.

## Notes

- Binary lookup mirrors AntiGem's AgentLocator: env var (`CLAUDE_BIN`, `CODEX_BIN`, `OPENCODE_BIN`, `AGY_BIN`), then well-known home paths (`~/.local/bin/...`, `~/.opencode/bin/opencode`, `~/.antigravity/bin/agy`, ...), then PATH. Set an env var to point at a custom install.
- `agy --version` may fail on some builds. The script records null and does not crash.
- The relay runs one child process per call. There is no session, no resume, no streaming.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
