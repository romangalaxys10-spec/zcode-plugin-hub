---
name: route-icm-swarm
description: Smart routing for ICM vs Swarmstorm vs LLM Orchestra vs in-chat. Use at the start of a non-trivial task in any of our plugins, and whenever the work might be a pipeline, a knowledge workspace, or a parallel swarm. Decides when each engine is actually beneficial.
---

# Route: ICM / Swarmstorm / Orchestra

Do not load every engine. Pick by the work, not by enthusiasm.

Check the combined case **first**. Then the single-engine rows. First match wins.

| Priority | Signal | Use | Why it is beneficial |
|---|---|---|---|
| 1 | Long pipeline **and** independent parts / parallel builders | **ICM stages + Swarmstorm workers** | ICM is disk state per stage; Swarmstorm is the execution layer |
| 2 | Sequential, repeatable stages; resumable; knowledge that accumulates; a process a person will run again | **ICM** (`orchestra_icm_init` or `icm-architect`) | Folder structure carries state; a wrong turn stops at a check; walk test works cold |
| 3 | Independent parts; parallel builders; shared-file risk; QA on a running app; user said swarm / delegate / fan out | **Swarmstorm** (`orchestrate` + `swarm` + `swarm-board`) | Workers settle shared files before merge; verifiers walk the product |
| 4 | Multi-model plan / code / review; user wants different models per role | **LLM Orchestra** (`orchestra_pipeline` / `CreateSession`) | Role routing on models already in ZCode |
| 5 | Creative / ambiguous new feature | fable-brainstorming **then** this table | Intent before structure |
| 6 | One file, typo, quick fix, single question, already-running swarm next task | **In-chat / fast** | ICM or a swarm here is ceremony |

## Not beneficial (do not start)

- ICM for a thing done twice, a chat that fits in one prompt, or real-time multi-agent (ICM says so itself — that is Swarmstorm).
- Swarmstorm for a solo note, a knowledge bundle, or a task with no independent slices.
- Orchestra session dispatch when roles are unbound and the user did not ask for multi-model.
- Any of the three in `/fast` when it would have to be proposed and approved first.

## Compose (when both help)

1. Generative UI form if the entry is `/smart`, `/fable`, or `/swarm` (skip in `/fast`).
2. `orchestra_icm_init` with the task (stages `01_plan` / `02_code` / `03_review`, or ICM forms that fit: pipeline, knowledge bundle, system map).
3. Swarmstorm `orchestrate` proposes the run; workers write into the ICM stage `output/`; verifiers write `check.md`.
4. Orchestra bindings still pick planner / coder / reviewer models for seats when those tools exist.

## How to run each

- ICM: `orchestra_icm_init` → follow stamped `AGENTS.md`. Or follow `icm-architect` Build / Restructure.
- Swarmstorm: `orchestrate` *Propose the run* → `Go, or adjust?` → `swarm` dispatch. Never invent a board reply.
- Orchestra: `orchestra_config` (locked split in `~/.llm-orchestra/config.json`) → `orchestra_pipeline` → `CreateSession`.

## Install notes

ICM method: `llm-orchestra/skills/icm-architect/` (RinDig, MIT) and a copy in `swarmstorm/skills/icm-architect/`.
Swarmstorm: `swarmstorm` plugin (Ovich, MIT), skills flattened for ZCode.
This router is the one home for the decision. Other plugins link here; they do not restate the table.
