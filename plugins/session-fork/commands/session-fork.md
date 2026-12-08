---
description: Fork a ZCode session at a chosen turn into a new branch
allowed-tools: Read, Bash
argument-hint: [session id or title fragment] [turn number]
---
Invoke the `session-fork` skill with this input: **$ARGUMENTS**

If empty, list the 20 most recent sessions, ask which to fork and where to
branch, then run the skill's workflow (turns, dry-run, fork).
