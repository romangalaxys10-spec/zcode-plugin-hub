---
name: attention-inbox
description: Queue something that needs a human, or resolve it. Use when you need an approval, when a task is stalled, or when the user asks "what needs me". Do not poll. Add, tell the user the id, end the turn.
---

# Attention Inbox

dsh-superagent panel rule: show only what needs a person. Healthy work takes no space.

## Script

`scripts/attention.py`. Store: `~/.zcode/attention/inbox.jsonl` + `resolved.jsonl`.

```bash
python3 scripts/attention.py add --kind approval --title "force push?" --detail "may I force push main" --source manual
python3 scripts/attention.py add --kind question --title "which model?" --detail "opus or sonnet for this refactor"
python3 scripts/attention.py list
python3 scripts/attention.py pending-count
python3 scripts/attention.py show --id <id>
python3 scripts/attention.py resolve --id <id> --decision allow --note "ok once"
python3 scripts/attention.py resolve --id <id> --decision answer --note "use sonnet"
```

Kinds: `approval`, `question`, `stalled`, `failed`, `review`.

## Procedure

1. Need a yes/no or a missing fact: `add`, then END THE TURN. Tell the user the id and the question in one sentence.
2. User answers: `resolve` with allow / deny / answer.
3. jarvis-tasks `need`: mirror here with `--source jarvis-tasks --ref <task-id>`.
4. repo-superagent needs_human: mirror with `--source repo-superagent`.
5. Do not add an item the user just answered in the same sentence.

## Wired outputs

`add` pings [[phone-bridge]] if `~/.config/zcode-phone-bridge/config.json` exists.
jarvis-tasks `need` already mirrors here. repo-superagent `needs_human` should too.

## Hard rules

- Never execute the thing waiting for approval. The inbox is the stop.
- Pending cap 100. Never drop a pending item to make room.
- `list` prints one JSON object per item, then a summary line.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
