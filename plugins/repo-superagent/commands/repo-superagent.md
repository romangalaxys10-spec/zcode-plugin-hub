---
description: Poll GitHub for @superagent requests and work them as tracked items
allowed-tools: Agent, Bash, Read, Write, Edit, Glob, Grep
argument-hint: init | poll | list [--state S] | show <id> | work <id> [--exec CMD] [--ship] | resolve <id> [--ok] [--note N] | dryrun-list | filter --text T --user U
---

Invoke the `repo-superagent` skill with this input: **$ARGUMENTS**

Empty args: run `poll`, then `list` and report new items in one line each
(state, repo, requester). Do not start working items without the operator
picking one.
