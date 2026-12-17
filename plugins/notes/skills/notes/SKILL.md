---
name: notes
description: Search, create, edit or tick persistent notes and to-do lists. Use when the user says "note that", "remember this on my list", "what's on my todos", or asks the agent to read or update the notepad. Not for standing preferences (use prefs-memory).
---

# Notes

Port of AntiGem Notes (`NotesRepository.kt`). Store: `~/.zcode/notes/notes.jsonl`.

## Script

`scripts/notes.py` (stdlib only).

```bash
python3 scripts/notes.py add --title "deploy key" --text "lives in 1Password"
python3 scripts/notes.py add --title "groceries" --todo
python3 scripts/notes.py item <id> add "eggs"
python3 scripts/notes.py item <id> toggle eggs
python3 scripts/notes.py list --query deploy
python3 scripts/notes.py list --kind todo
python3 scripts/notes.py get <id>
python3 scripts/notes.py update <id> --text "new body" --pin true
python3 scripts/notes.py delete <id>
```

## Procedure

1. Search before you create. Do not duplicate a note that is already there.
2. A standing instruction ("always reply in English") is prefs-memory, not a note.
3. A fact about this project ("the API is at :8080") can be a note if the user asked to remember it.
4. Todos have `items`. Tick with `item toggle`. Do not rewrite the whole list to tick one box.
5. Pin is for the few notes that should stay on top.

## Hard rules

- Never store API keys or passwords in a note. Point at the vault path instead.
- Every mutation prints one JSON line with the note.
- Deleted is deleted. Confirm before `delete` when the user did not name the id.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
