# LLM Orchestra

Antigravity-style role routing for ZCode: one model **plans**, one **writes code**, one **reviews / QA**. Default dispatch uses models already configured in ZCode (`CreateSession`). No API keys for that mode.

Version 0.3.0. ICM method (RinDig/icm-architect, MIT) and Swarmstorm compose via `route-icm-swarm`.

## Commands

- `/orchestra <task>` — plan → code → review
- `/icm <task>` — same pipeline as a resumable ICM workspace
- `/form` — generative UI: goal + planner/coder/reviewer
- `/qa <target>` — QA with the reviewer as lead
- `/orchestra-config` — show or set bindings
- `/orchestra-models` — ListModels + suggested split

## Tools

`orchestra_config` `orchestra_suggest` `orchestra_pipeline` `orchestra_ask` `orchestra_log` `orchestra_providers` `orchestra_icm_init` `orchestra_icm_status` `orchestra_form`

## First run

The skill detects unconfigured roles, calls ListModels, suggests a split (reviewer prefers a different family than coder), and saves it to `~/.llm-orchestra/config.json`.

## Dispatch

**session** (default): conductor spawns a ZCode session per phase. Coder needs the repo open as a project.

**api**: optional OpenAI-compatible / Anthropic providers in `~/.llm-orchestra/config.json`. Good for one-shot plan/review. Coder still needs a session to edit files.

## Smart routing

First match: pipeline+parallel → ICM stages + Swarmstorm workers; resumable → ICM; independent parts → Swarmstorm; multi-model → orchestra; creative → brainstorm; trivial / `/fast` → in-chat.

## License

MIT for this packaging. ICM and Swarmstorm keep their upstream licenses.
