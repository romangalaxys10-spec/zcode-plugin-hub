---
name: gen-ui-form
description: Generative UI form for goals and model-role picks. Use at the start of /swarm, /smart, /fable, /qa, /form, orchestrate, validate-delivery, ship-audit, plan-forecaster, repo-superagent, root-cause, jarvis-tasks, write-plan, stitch-ui, ui-polish, pixel-review, anytest — whenever the run will spawn models, seats, or a pipeline. Skip in /fast and on trivial one-file tasks.
---

# Generative UI form

One home for the AskUserQuestion form. Other skills call this; they do not re-implement it.

## When to show

Show the form before a multi-model, multi-seat, or pipeline run.

Skip: `/fast`, typo/one-file, a swarm that is already running and only needs the next task posted, a user who said "don't ask".

## How to show

1. Call host `ListModels`.
2. Call `orchestra_form` with `{ models_text, task, surface }`.
   - `surface`: `swarm` | `qa` | `fable` | `smart` | `generic` (default generic).
3. Call **AskUserQuestion** with the returned `questions`.
4. Map labels back to model ids (strip ` (Recommended)`).
5. `orchestra_config` `set.roles` unless the user picked in-chat / keep lock.
6. If Goal was ICM: `orchestra_icm_init`.
7. If Goal was in-chat: stay on this model, no session dispatch.

If `orchestra_form` or AskUserQuestion is missing, use the locked split in `~/.llm-orchestra/config.json` and say so once. Never invent a model id.

## Surfaces

| Surface | Extra question focus |
|---|---|
| `swarm` | Goal includes: propose swarm / ICM+swarm / in-chat |
| `qa` | Goal includes: run QA now / build a verifier / ship-audit; reviewer is the lead model |
| `fable` | after boost, before implement |
| `smart` | before PLAN phase |
| `generic` | the standard four questions |

## Locked default (this host)

- planner `account:zai-individual-coding-plan/GLM-5.4$max`
- coder `openrouter/anthropic/claude-sonnet-5.5`
- reviewer `83cde5a0-a748-4b1a-bd3a-6e1c1d4bab7d/gpt-5.6-terra`

Change with `/orchestra-config`. First match routing is `route-icm-swarm`.
