---
name: checkpoints
description: Snapshot a project into a hidden shadow git repo before agent edits, then list, diff or restore. Use before multi-file edits, refactors, dependency upgrades, or any change the user may want to undo. Does not touch the project's own .git.
---

# Checkpoints

Port of AntiGem's project checkpoints (`agy_ide_bridge/pkg/checkpoint`).
One hidden git repository per project under `~/.zcode/checkpoints/<key>/git`.
The project's own `.git` is never used as the object store.

## When to snapshot

- Before the first Edit/Write of a multi-file change.
- Before a refactor, a dependency bump, a migration, or a generated-code rewrite.
- When the user says "checkpoint", "save a restore point", or "if this goes wrong I want to roll back".
- Not for every single-file tweak. That is noise.

## Script

`scripts/checkpoints.py` (stdlib only). Always pass `--path <project>`.

```bash
# Save
python3 scripts/checkpoints.py --path /path/to/project snapshot --label "before auth refactor"

# List
python3 scripts/checkpoints.py --path /path/to/project list --limit 10

# What would change if we restored
python3 scripts/checkpoints.py --path /path/to/project diff <id>

# Restore (never without --yes, and never without showing the diff first)
python3 scripts/checkpoints.py --path /path/to/project restore <id> --yes

# Files inside a snapshot
python3 scripts/checkpoints.py --path /path/to/project show <id>
python3 scripts/checkpoints.py --path /path/to/project show <id> src/app.py
```

## Hard rules

1. `restore` without `--yes` is a dry run. Show the `--stat` output and wait for the user to say yes.
2. Never restore on top of uncommitted work the user did not agree to lose. Snapshot first, then restore.
3. Never `push` the shadow repo. Never rewrite the project's own git history.
4. Excludes match AntiGem: `node_modules/`, `.gradle/`, `__pycache__/`, `.venv/`, `build/`, `dist/`, `target/`, `.idea/`, `.DS_Store`.
5. If `git` is missing, say so and stop. Do not invent a tar-file fallback unless the user asks.
6. The store living inside the project is refused.

## Output

`snapshot` and `restore --yes` print one JSON line:
`{"ok": true, "id": "a1b2c3d", ...}`. Use that `id` in the reply.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.

## Generative UI form

Before any multi-model, multi-seat, or pipeline run, show the `gen-ui-form` skill: ListModels → `orchestra_form` (surface `generic`) → AskUserQuestion → `orchestra_config`. Skip in `/fast` and on trivial one-file tasks. Missing tools: locked split in `~/.llm-orchestra/config.json`.
