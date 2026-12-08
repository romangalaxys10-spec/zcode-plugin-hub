---
name: swarm
description: Use when the user asks to swarm, delegate, or parallelize work, or types /swarm. Primary engine is Swarmstorm (Ovich/swarmstorm): this session orchestrates, N workers take tasks, verifiers test the running result, shared files settle before merge. Fallback is the local worktree partition (non-overlapping slices, one agent per worktree, verified merge). Use the fallback when the swarm-board CLI is missing or the user wants a tiny mechanical refactor.
---

# Swarm

**Generative UI form first** (if `orchestra_form` exists): ListModels → `orchestra_form` with the task → AskUserQuestion (Goal, Planner, Coder, Reviewer). Apply with `orchestra_config`. Missing tools: use the locked split in `~/.llm-orchestra/config.json`.

## Primary: Swarmstorm

Follow the installed `swarmstorm` skills, in this order:

1. `orchestrate` — Propose the run (protocol, seats, phases, loop). Read its `references/charter.md` and the closest protocol before proposing.
2. `swarm` — task swarm dispatch (workers + verifiers).
3. `swarm-board` — the board CLI (`$S`). Do not invent board replies.
4. Optional: `brainswarm` / `write-plan` / `validate-delivery` as the work fits.

Seat models: use the orchestra bindings (planner → orchestrator/architect, coder → workers, reviewer → verifiers) when `llm-orchestra` tools are in the session. Otherwise current model.

If the user said `/swarm <task>`, propose the run in one message and end on `Go, or adjust?`. Do not start workers before a yes.

## Fallback: worktree partition (this plugin's original)

Use when swarmstorm's board CLI is missing, or the user says "just worktrees":

1. PARTITION: split the refactor into N slices (one file or module each).
   Build the slice table: slice id, files touched, instruction. If any two
   slices touch the same file, REFUSE and tell the user which files collide.
   Max N = 4 concurrent.
2. WORKTREE per slice: `python3 "${ZCODE_PLUGIN_ROOT:-$HOME/.zcode/workspace/default/plugins/swarm}/skills/swarm/scripts/worktree_tool.py" create --repo . --branch swarm/<slice-id>` (creates and checks out the worktree).
3. AGENT per slice: one fresh subagent, self-contained brief: the slice
   instruction, the exact files it may touch, the worktree path, the test
   command, and "touch nothing else".
4. VERIFY per slice: `worktree_tool.py test --path <worktree> -- <test cmd>`
   (runs with a timeout). A slice that fails tests is quarantined: its branch
   stays as refs/heads/swarm/<slice-id>, never deleted silently.
5. MERGE sequentially into main: merge one verified branch, re-run the full
   test suite, only then merge the next. A failing merge aborts the rest and
   reports state.
6. CLEANUP: list worktrees with `worktree_tool.py list --repo .`; remove only
   merged ones.

## Hard rules

- Never merge two branches without a test run in between.
- Quarantined branches are reported, not deleted.
- The user's current branch is never checked out inside a worktree.
- Never invent a swarm-board or orchestra reply.
- Show the generative UI form before a multi-seat run.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.

## Generative UI form

Before any multi-model, multi-seat, or pipeline run, show the `gen-ui-form` skill: ListModels → `orchestra_form` (surface `swarm`) → AskUserQuestion → `orchestra_config`. Skip in `/fast` and on trivial one-file tasks. Missing tools: locked split in `~/.llm-orchestra/config.json`.
