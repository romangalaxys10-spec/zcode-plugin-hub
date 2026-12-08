---
name: llm-orchestra
description: Use when the user wants to route different models to different roles (which model plans, which writes code, which reviews/QA), run a plan→code→review pipeline across models, or configure LLM Orchestra bindings. Antigravity-style multi-model coding pipeline using models already configured in ZCode.
---

# LLM Orchestra

Bind one model to **planner**, one to **coder**, one to **reviewer/QA**, then run the task through that pipeline. Default dispatch is ZCode sessions (`CreateSession` with a `model` field), so it uses the providers already configured on this host. No API keys required for session mode.

## Tools

MCP server `llm-orchestra` (in-session names):

- `mcp__llm-orchestra__orchestra_config`
- `mcp__llm-orchestra__orchestra_suggest`
- `mcp__llm-orchestra__orchestra_pipeline`
- `mcp__llm-orchestra__orchestra_ask`
- `mcp__llm-orchestra__orchestra_log`
- `mcp__llm-orchestra__orchestra_providers`
- `mcp__llm-orchestra__orchestra_icm_init`
- `mcp__llm-orchestra__orchestra_icm_status`
- `mcp__llm-orchestra__orchestra_form`

Host tools used for session dispatch: `ListModels`, `ListProjects`, `CreateSession`, `WaitSessions`, `ReadSession`, `SendToSession`.

If orchestra MCP tools are missing, this chat is older than the plugin. Tell the user to open a NEW chat (or fully quit and reopen ZCode) and retry. Never simulate orchestra output.

## ICM mode (resumable pipeline)

The plugin vendors [icm-architect](https://github.com/RinDig/icm-architect) (MIT) at `skills/icm-architect/`. Use it when the user says "icm", "resumable", or the task is long enough to want disk state.

1. `orchestra_icm_init` with the task (default root `./.icm`).
2. Follow the stamped `AGENTS.md`. Run 01_plan → 02_code → 03_review as usual, writing each real model reply into that stage's `output/`.
3. After each stage write `check.md` (`pass` / `fail: why`). A fail stops the next stage.
4. `orchestra_icm_status` reports what exists. Resume from the first missing output. Do not re-run a passed stage unless the user asks.

Set `pipeline.icm: true` in `~/.llm-orchestra/config.json` to make every `/orchestra` run stamp an ICM first.

## First-run setup (do this before any pipeline)

1. Call `orchestra_config` with no arguments.
2. If `configured` is `false`:
   1. Call the host `ListModels` tool.
   2. Pass the full ListModels text to `orchestra_suggest`.
   3. Call `orchestra_config` with `set.roles` = the suggestion (plus any user override stated in the request).
   4. Tell the user the three bindings in one line each, and that `/orchestra-config` changes them.
3. If the user named models (GLM-5.4, Claude, GPT, Gemini, AGY, ...), match them to ListModels ids. Do not guess an id that is not in the ListModels output. A `disabled` default or audio/embedding row is not a coding model.

## Pipeline execution (full)

Run phases in order. Never invent a phase reply.

### 0. Project

Session dispatch needs a project. Call `ListProjects` with a query of the current folder name. Use the project that matches the working directory. If none matches:

- API-bound roles still work via `orchestra_ask`.
- Otherwise STOP multi-session dispatch. Tell the user: "Multi-model session dispatch needs the target repo open as a ZCode project. Open it and retry, or configure API providers." Do not pretend a session ran.

### 1. Plan (planner model)

1. Gather short context: top-level files, the task's module, constraints. Do not dump the whole repo.
2. `orchestra_pipeline` with `mode: "full"` (or the user's requested mode) to get filled prompts and models.
3. `CreateSession` with `model` = planner model id (verbatim from ListModels / config) and the plan prompt.
4. `WaitSessions` for that operation.
5. `ReadSession` and keep the assistant text as THE PLAN.
6. Show the user a 5-line plan digest (goal, file count, top risk).

### 2. Code (coder model)

1. `CreateSession` on the coder model with the code prompt + THE PLAN.
2. Wait and read. The coder session edits the shared project.
3. Collect changes: `git diff` (or `git status` + the FILES CHANGED list if not a git repo).
4. If the coder session failed to start or returned no files, report that. Do not implement the whole feature yourself and call it the coder's work.

### 3. Review / QA (reviewer model)

1. Build the review prompt with the diff (truncate huge diffs to the changed files' hunks, say you truncated).
2. `CreateSession` on the reviewer model. Wait and read.
3. Find the line `VERDICT: PASS` or `VERDICT: FAIL`.
4. If FAIL and `review_loops` remain: `SendToSession` to the coder session with `fixPrompt` (review findings). Re-collect diff. Review again.
5. After the last loop: report verdict, findings by severity, files changed, and which model produced what.

## Single-phase shortcuts

- Plan only: `orchestra_pipeline` mode `plan`, then run only the plan phase.
- Review existing work: mode `review` with a diff.
- One-shot to one role: `orchestra_ask`. If it returns `dispatch: "session"`, run the envelope. If `dispatch: "api"`, the reply is already in the result.

## Hard rules

- Never invent a planner/coder/reviewer reply. Only use text from `ReadSession` or an `orchestra_ask` api `text` field.
- Never send API keys, password files, or `.env` contents to a model.
- Quote model ids exactly: `providerId/modelId`, optional `$level` from that row's levels.
- A row whose only non-disabled level is missing, or whose default is `disabled`, is not usable.
- If CreateSession is unavailable in this chat, disclose single-model fallback: you may plan/implement in this session and send the diff to `orchestra_ask` on the reviewer role (API or another session). Say that it was not a full multi-model run.
- The reviewer's VERDICT line is the QA gate. Do not upgrade FAIL to PASS.
- Do not mix this plugin with chatgpt-headless auto-review; they are different layers.

## Config file (advanced)

`~/.llm-orchestra/config.json` (project override: `.llm-orchestra.json`):

```json
{
  "dispatch": "session",
  "roles": {
    "planner": "account:zai-individual-coding-plan/GLM-5.4$max",
    "coder": "new-provider-9/claude-sonnet-4-6",
    "reviewer": "83cde5a0-a748-4b1a-bd3a-6e1c1d4bab7d/gpt-5.6-terra"
  },
  "pipeline": { "review_loops": 1, "require_review_pass": true },
  "providers": {
    "zai": {
      "type": "openai",
      "baseURL": "https://api.z.ai/api/paas/v4",
      "apiKeyEnv": "ZAI_API_KEY"
    }
  }
}
```

`qa` empty = reviewer. `architect` empty = planner. Role object form `{ "provider": "...", "model": "..." }` forces API dispatch for that role.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.

## Generative UI form

Before any multi-model, multi-seat, or pipeline run, show the `gen-ui-form` skill: ListModels → `orchestra_form` (surface `generic`) → AskUserQuestion → `orchestra_config`. Skip in `/fast` and on trivial one-file tasks. Missing tools: locked split in `~/.llm-orchestra/config.json`.
