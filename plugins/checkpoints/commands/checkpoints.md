---
description: Snapshot, list, diff or restore a project with a shadow git checkpoint
allowed-tools: Bash, Read, Write, Edit, Glob, Grep
argument-hint: snapshot | list | diff <id> | restore <id> [--yes] | prune
---

Invoke the `checkpoints` skill with this input: **$ARGUMENTS**

Empty args: run `list` on the current working directory and show the last
five snapshots. `restore` without `--yes` shows the diff and waits for an
explicit yes from the user before writing any file.
