---
name: config-sync
description: Export one canonical provider/MCP config to every harness format (ZCode, Claude Code, Codex CLI, OpenCode, Cursor, Cline, Roo Code, Goose) with dry-run diffs. Use when configs drift between tools or a new tool needs the same servers.
---

# Config Sync

## Canonical source

`~/.config/config-sync/canonical.json` (0600). Shape:

    {"providers": {"zai": {"base_url": "...", "api_key_env": "ZAI_API_KEY"}},
     "mcpServers": {"web-reader": {"transport": "http", "url": "..."}}}

Env var NAMES only. The file never contains secret values; that is the
contract that makes syncing safe.

## Procedure

1. VALIDATE: parse the canonical file; every provider must name an api_key_env
   that is a name, not a value (a value that looks like a key aborts the run).
2. DRY-RUN: `python3 skills/config-sync/scripts/sync_configs.py --dry-run`
   prints a per-target diff. Show it to the user.
3. WRITE: run without --dry-run (add --force to overwrite files whose content
   differs). Without --force, differing files are skipped and reported.
4. VERIFY: for each written file, re-parse it as JSON and confirm the server
   set matches the canonical set.

## Hard rules

- Never write a secret value into any rendered config.
- Never overwrite a differing target without --force and a shown diff.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
