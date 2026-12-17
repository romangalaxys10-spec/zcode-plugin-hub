---
description: Sync the canonical config out to all harness formats
allowed-tools: Read, Bash, Write
argument-hint: [targets...]
---

Invoke the `config-sync` skill with this input: **$ARGUMENTS**

If $ARGUMENTS is empty, ask what the user wants and follow the skill.

With no targets, syncs all known formats with a dry-run diff first.