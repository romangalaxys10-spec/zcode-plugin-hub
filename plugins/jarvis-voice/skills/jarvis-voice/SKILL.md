---
name: jarvis-voice
description: Speak a short Jarvis line on macOS with `say`. Use when the user wants spoken task updates, or after a jarvis-tasks item finishes. No microphone, no wake word. `off` silences until `on`.
---

# Jarvis Voice

AntiGem Jarvis voice, Mac edition: `say` only. Pairs with [[jarvis-tasks]].

## Script

`scripts/jarvis_voice.py`

```bash
python3 scripts/jarvis_voice.py speak "Tests are green."
python3 scripts/jarvis_voice.py tasks
python3 scripts/jarvis_voice.py off
python3 scripts/jarvis_voice.py on
python3 scripts/jarvis_voice.py status
```

## Procedure

1. Speak only what a person can use: done, failed, needs a decision. Not every log line.
2. One to three short sentences. No file paths, no markdown.
3. After a jarvis-tasks `finish`, call `speak` with the summary (first sentence).
4. `tasks` reads the active list. Do not poll in a loop.
5. If the user says "quiet" or "stop talking", `off`.

## Hard rules

- macOS only (`say`). On Linux this plugin does not work.
- No listening. If the user asks for wake-word Jarvis, say this plugin cannot hear them.
- Never speak a secret or a full API key.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
