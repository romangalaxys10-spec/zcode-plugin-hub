# LLM Orchestra

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-0.3.0-8b5cf6" />
  <img alt="roles" src="https://img.shields.io/badge/roles-planner%20%2F%20coder%20%2F%20reviewer-blue" />
  <img alt="no api key" src="https://img.shields.io/badge/session%20dispatch-no%20API%20keys-green" />
</p>

**You do not need three subscriptions.** You already have the models. Orchestra assigns them jobs.

```mermaid
flowchart LR
    T[/orchestra your task/] --> P["Planner<br/>GLM-5.4 $max"]
    P -->|plan.md| C["Coder<br/>FlashX-legal / Sonnet"]
    C -->|git diff| R["Reviewer<br/>GPT-5.6 terra"]
    R -- "VERDICT: FAIL" -->|fix loop| C
    R -- "VERDICT: PASS" --> Done([shipped])
```

A different family reviews the code so the coder cannot grade its own homework.

## ICM: the run lives on disk

```text
.icm/
├── AGENTS.md
├── stages/
│   ├── 01_plan/output/plan.md
│   ├── 02_code/output/changes.patch
│   └── 03_review/output/check.md   # pass | fail: why
```

Cold agent tomorrow? Open `AGENTS.md`, see the verdict, continue.

## Swarmstorm compose

Planning a big cut? ICM holds the state. Swarmstorm holds the workers. Reviewer still gets the last word.

## Commands

| | |
|---|---|
| `/orchestra <task>` | full pipeline |
| `/icm <task>` | resumable workspace |
| `/form` | pick models in a form |
| `/qa <target>` | reviewer as lead |
| `/orchestra-config` | change bindings |
| `/orchestra-models` | ListModels + suggested split |

## First run

Unconfigured roles → ListModels → suggested split → saved to `~/.llm-orchestra/config.json`.
Reviewer prefers a different family than coder.

## Dispatch

**session** (default): `CreateSession` on the bound model. Coder needs the repo open.
**api**: optional OpenAI-compatible / Anthropic providers. One-shot plan/review without a session.

## Smart routing

First match wins: pipeline+parallel → ICM + Swarmstorm · resumable → ICM · independent parts → Swarmstorm · multi-model → orchestra · trivial / `/fast` → in-chat.

Unofficial. Local use. Model replies come only from real tool calls.
