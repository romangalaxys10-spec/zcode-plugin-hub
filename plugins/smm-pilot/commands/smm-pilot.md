---
description: Run the SMM content pipeline: brand intake, calendar, drafts, gated publish
allowed-tools: Read, Write, Bash, Edit, Grep
argument-hint: <brand | calendar | draft <platform> [theme] | log <platform> [theme] | publish <platform> [draft-file]>
---
Invoke the `smm-pilot` skill with this input: **$ARGUMENTS**

If no arguments are given, check for `.smm/brand.json`: if missing, run the
BRAND intake; if present, show the two-week calendar path and the next
unposted theme, and ask which slot to draft.

Nothing publishes without a copy-paste folder under `.smm/out/` or an
in-session `--approved-by-human` confirmation on a configured CLI.
