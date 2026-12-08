# LLM Orchestra

A ZCode plugin that routes different models to different roles, Antigravity-style: one model **plans**, one **writes code**, one **reviews / QA**. Default dispatch uses the models already configured in ZCode (`CreateSession` with a `model` field). No API keys required for that mode.

Embeds [icm-architect](https://github.com/RinDig/icm-architect) (MIT, Van Clief & McDermott) as `skills/icm-architect/`. `/icm` stamps a resumable Pipeline workspace (`01_plan` / `02_code` / `03_review`) so a run lives on disk.

## Install (local dev market)

1. Plugin Marketplace → Add → Add Plugin Marketplace
2. Paste: `/Users/d/Documents/Projects/ZAI Support/plugins`
3. Personal → dev market → LLM Orchestra → Install
4. New task, then:

```
/orchestra create a tiny Node script that prints fizzbuzz 1-15
```

## First run

The skill detects unconfigured roles, calls `ListModels`, suggests a planner / coder / reviewer split (reviewer prefers a different family than coder), and saves it. Change it any time:

```
/orchestra-config
/orchestra-config suggest
/orchestra-config planner account:zai-individual-coding-plan/GLM-5.4$max
/orchestra-config coder new-provider-9/claude-sonnet-4-6
/orchestra-config reviewer 83cde5a0-a748-4b1a-bd3a-6e1c1d4bab7d/gpt-5.6-terra
```

Model ids come from ListModels. Append `$level` from that row's levels (for example `$max`).

## Tools

| Tool | What it does |
| --- | --- |
| `orchestra_config` | Get / set / reset role bindings |
| `orchestra_suggest` | Pick a split from ListModels text |
| `orchestra_pipeline` | Build phase prompts + models |
| `orchestra_ask` | One-shot to a role (API now, or session envelope) |
| `orchestra_log` | Recent run metadata (no prompts) |
| `orchestra_providers` | List or ping API providers |

## Commands

| Command | What it does |
| --- | --- |
| `/orchestra <task>` | Full plan → code → review pipeline |
| `/orchestra-config [role] [model]` | Show or set bindings |
| `/orchestra-models` | ListModels + suggested split |
| `/icm <task>` | Same pipeline, resumable ICM workspace |

## Dispatch modes

**session** (default). The conductor (this chat) spawns a ZCode session per phase on the bound model. The coder session edits the shared project. Needs the target repo open as a project.

**api**. Set `providers` in `~/.llm-orchestra/config.json` and bind a role to `{ "provider": "zai", "model": "glm-5.4" }`. One-shot calls go straight to the provider. Good for plan/review without spawning sessions. The coder still needs a session (or your current chat) to edit files.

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
    "zai": { "type": "openai", "baseURL": "https://api.z.ai/api/paas/v4", "apiKeyEnv": "ZAI_API_KEY" },
    "openrouter": { "type": "openai", "baseURL": "https://openrouter.ai/api/v1", "apiKeyEnv": "OPENROUTER_API_KEY" },
    "anthropic": { "type": "anthropic", "baseURL": "https://api.anthropic.com/v1", "apiKeyEnv": "ANTHROPIC_API_KEY" }
  }
}
```

Project override: `.llm-orchestra.json` in the repo. userConfig (plugin settings) wins over files for the three core roles.

## Files

```
.zcode-plugin/plugin.json
.mcp.json
lib/config.mjs      merge + persist + resolve roles
lib/pipeline.mjs    prompts, ListModels parser, suggest
lib/call.mjs        OpenAI-compatible + Anthropic HTTP
mcp/server.mjs      stdio JSON-RPC tools
skills/llm-orchestra/SKILL.md
commands/*.md
```

Unofficial, local use. Model replies come only from real tool calls.
