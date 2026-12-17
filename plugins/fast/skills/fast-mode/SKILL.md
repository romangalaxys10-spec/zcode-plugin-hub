---
name: fast-mode
description: "Use when the user says fast mode / 快 / hurry, or for repeat hot-path operations (sends, lookups, checks). Single bash call + one line back, zero ceremony. Pairs with the fable ULTRA speed prompt and pre-built shortcut scripts."
---

# Fast Mode

Speed protocol for hot-path requests. Wall-clock of an agent turn is mostly
ceremony (LLM turns × tool round-trips × todo churn) — measured 0.6 s of real
send inside a 1–4 min turn. Fast mode strips the ceremony.

## Rules

1. **One bash call. One line back.** No todo writes, no file checks, no daemon
   probes, no verification readbacks, no bookkeeping mid-turn.
2. **Prefer the shortcut script.** If a shortcut exists for this operation
   (check the fable corpus: `~/.fable/corpus.jsonl`, or the project's
   `.smart/workflows.md`), run it — second runs are ~100× faster than
   re-walking the pipeline.
3. **The one line must carry success/failure** (ok/exit code). Silence or a
   partial failure is worse than slowness.
4. **If no shortcut exists yet and the op will repeat:** build it in this turn
   (one script), use it, and record it in the fable corpus — the 2nd run is
   the payoff.
5. Adopt the fable ULTRA speed prompt style for the reply
   (`plugins/fable/vendor/speed-prompt/ULTRA_SPEED.md`): answer first, zero
   ceremony, terse preamble.
6. **Escalation clause:** anything needing real reasoning (architecture,
   concurrency, security) does not get fast-mode treatment — hand off to the
   smart loop instead.

## What fits fast (and what does not)

**Orchestra (yes, if locked).** `~/.llm-orchestra/config.json` already has the split. One `orchestra_ask` on an API-bound role is one call — that is fast. Do **not** show the generative UI form on the fast path unless the user asks to change models. Do **not** `CreateSession` a full planner/coder/reviewer pipeline in a fast turn (that is smart/orchestra territory).

**Swarm / Swarmstorm (only if already approved or trivially mechanical).**
A swarm that has to propose seats, open a board and wait for a go is ceremony — escalate to `/swarm` or `/smart`. The only swarm that fits fast:
- the old worktree partition, max 3 slices, files do not overlap, one bash dispatch, already have `worktree_tool.py`; or
- a Swarmstorm run the user already said go on, and you are only posting the next task.

If the user says "swarm this" in fast mode and it is not already running: reply one line `This needs /swarm (or /smart) — not a fast-path fan-out` and stop. Do not open a form, do not spawn workers.

**Form skip.** Generative UI (`orchestra_form` → AskUserQuestion) is skipped in fast mode. Locked split wins. If the user types `/fast` and also wants to pick models, they can say so; otherwise do not ask.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
