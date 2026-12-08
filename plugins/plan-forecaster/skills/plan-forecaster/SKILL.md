---
name: plan-forecaster
description: Forecast coding-plan quota burn against the reset date and gate big tasks with a fits-or-split check. Use before starting large refactors or when the user asks how long their quota lasts.
---

# Plan Forecaster

## Setup (once)

`~/.config/zcode-plan-forecaster/config.json` (0600):

    {"reset_day": 1, "reset_time": "00:00", "quota_tokens": 300000000, "timezone": "local"}

## Procedure

1. FORECAST: `python3 skills/plan-forecaster/scripts/forecast.py --days 14`.
   Read the per-day burn, the projection to reset, and the fit verdict.
2. GUARD: before any task estimated above 5% of quota, run
   `forecast.py --check <tokens>`. Exit 0 fits; exit 30 does not fit, and the
   skill must propose splitting the task or deferring to after reset.
3. REPORT: show burn per day, days remaining, projected burn at reset, and the
   headroom number. Note honestly when outputTokens=0 proxy quirks make the
   output figure a lower bound.

## Hard rules

- Never silently start a task that fails the --check.
- Estimates are the user's or the agent's; label them as estimates.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.

## Generative UI form

Before any multi-model, multi-seat, or pipeline run, show the `gen-ui-form` skill: ListModels → `orchestra_form` (surface `smart`) → AskUserQuestion → `orchestra_config`. Skip in `/fast` and on trivial one-file tasks. Missing tools: locked split in `~/.llm-orchestra/config.json`.
