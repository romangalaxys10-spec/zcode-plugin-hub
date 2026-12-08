---
name: session-fork
description: Fork a ZCode session at any turn into a new branch. Use when the user wants to branch a conversation, retry a different approach from an earlier point, or "fork this chat". Backs up the store first; never modifies the source session.
---

# Session Fork

Script: `skills/session-fork/scripts/fork_session.py` (stdlib only). Default
store: `~/.zcode/cli/db/db.sqlite` (override with `--db`).

## Workflow

1. IDENTIFY the session: ask the user which session (they can give an id, or
   describe it; list candidates with
   `sqlite3 -readonly ~/.zcode/cli/db/db.sqlite "select id, title from session
   order by time_updated desc limit 20"`).
2. SHOW the turns so the user picks the branch point:
   `python3 <script> turns <session-id>`
3. FORK: `python3 <script> fork <session-id> --upto-seq <n> [--title "..."]`
   - Omit `--upto-seq` to fork the whole conversation.
   - Always run `--dry-run` first and show the user the copy count.
4. REPORT: the script prints the new session id, the backup path, and the
   title. The forked session appears in the ZCode session list; the user opens
   it from there.

## Hard rules

- NEVER modify or delete the source session. Forking is copy-only.
- The script backs up the store to `~/.zcode/cli/db/backups/` before every
  write. Never delete those backups.
- If anything fails mid-write it rolls back; report the failure and the backup
  path, do not retry blindly.
- Do not run while a fork target session is actively streaming in another
  window; close/idle first.

## Honest limits

- Copies session, messages and parts. Queued inputs, todos and other side
  tables are intentionally not copied (v1 scope).
- The new session opens with the copied history; model context is rebuilt by
  ZCode on resume as with any resumed session.
- Tested on the current store schema; if ZCode changes its schema, re-verify
  with a db copy before use.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.

## Generative UI form

Before any multi-model, multi-seat, or pipeline run, show the `gen-ui-form` skill: ListModels → `orchestra_form` (surface `generic`) → AskUserQuestion → `orchestra_config`. Skip in `/fast` and on trivial one-file tasks. Missing tools: locked split in `~/.llm-orchestra/config.json`.
