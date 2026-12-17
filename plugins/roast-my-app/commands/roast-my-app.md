---
description: Score a live web app 1-5 across six dimensions and roast it with a shareable scorecard.
allowed-tools: Read, Bash, Write, WebFetch
argument-hint: <app URL> [screens to judge]
---
Invoke the `roast-my-app` skill with this input: **$ARGUMENTS**

- No arguments: ask for the app URL, then run the full capture -> score ->
  verdict -> scorecard workflow.
- With a URL: capture it (browser tool if available, else request screenshots),
  run `header_probe.py`, score the 6 dimensions, and end with the `SCORECARD`
  block the user can post to Reddit or X.
