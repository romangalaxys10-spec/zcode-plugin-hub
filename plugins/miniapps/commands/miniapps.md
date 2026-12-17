---
description: Scaffold, validate and package an AntiGem mini app
allowed-tools: Agent, WebSearch, WebFetch, Read, Write, Edit, Bash, Grep, Glob
argument-hint: "<command> [args]  (scaffold --id X --name Y, validate DIR, pack DIR, docs)"
---
Invoke the `miniapps` skill with this input: **$ARGUMENTS**

When args are empty: run `python3 skills/miniapps/scripts/miniapps.py docs` to
print the docs location, then ask which app to scaffold.
