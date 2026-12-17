---
name: live-desk
description: Start a read-only local web desk for watching ZCode sessions and token usage live. Use when the user wants to watch what the agent is doing in a browser, review recent sessions visually, or check today's token burn at a glance.
---

# Live Desk

Script: `skills/live-desk/scripts/live_desk.py` (stdlib only, Python 3).

## Workflow

1. START: `python3 skills/live-desk/scripts/live_desk.py` (optional `--port N`).
   It prints a link like `http://127.0.0.1:<port>/<secret>`.
2. SHARE the link with the user and tell them: it auto-refreshes every 5
   seconds; the secret in the link is what grants access, so do not share it.
3. STOP: Ctrl+C in the terminal (or kill the process). Nothing persists; each
   start prints a fresh link.

## Hard rules

- Read-only by construction: the sqlite store is opened `mode=ro`, the server
  binds 127.0.0.1 only, and wrong tokens get 404. Never loosen any of these.
- One desk per terminal; the server blocks the terminal it runs in, so run it
  in the background if the user wants the session back.

## Honest limits

- Message text is truncated to 4000 chars per message in the view; it is a
  monitor, not an archive browser.
- Shows the 40 most recently updated non-archived sessions.
- Today's token line depends on what rollout logs record; the outputTokens=0
  proxy quirk makes output figures lower bounds.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
