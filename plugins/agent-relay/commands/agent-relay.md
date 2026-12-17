---
description: Detect the four AntiGem coding agents or relay a one-shot prompt to claude/codex/opencode
allowed-tools: Agent, WebSearch, WebFetch, Read, Write, Edit, Bash, Grep, Glob
argument-hint: detect | ask --agent claude|codex|opencode --prompt TEXT [--cwd DIR] [--timeout S] [--model M]
---

Invoke the `agent-relay` skill with this input: **$ARGUMENTS**

Empty args: run `detect` and show the JSON table of the four agents (claude, codex, opencode, agy) with path and version. If the argument names an agent that is missing from the detect output, say which binary was not found and stop, rather than guessing. Never put secrets in the prompt text.
