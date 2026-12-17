# ZCode Plugin Hub

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
  <img alt="plugins" src="https://img.shields.io/badge/plugins-29-blue" />
  <img alt="multi-model" src="https://img.shields.io/badge/multi--model-planner%20%2F%20coder%20%2F%20reviewer-8b5cf6" />
</p>

> **One chat plans. Another writes code. A third tears the diff apart.**
> Then a swarm of workers settles shared files before you ever see a merge conflict.

**LLM Orchestra** routes the models you already pay for into roles.
**Swarmstorm** turns them into a crew.
**ICM** leaves a folder you can reopen tomorrow and know exactly where the run stopped.

No extra API keys. No new subscription. The models are the ones already in ZCode.

```mermaid
flowchart LR
    U[You - orchestra or swarm] --> F[Generative form]
    F --> P[Planner]
    P --> C[Coder]
    C --> R[Reviewer]
    R -->|FAIL| C
    R -->|PASS| D[One branch reviewed]
```

```mermaid
flowchart TB
    O[Orchestrator] --> W1[Worker 1]
    O --> W2[Worker 2]
    O --> W3[Worker 3]
    W1 -- claims file X --> L[Peer lock]
    W2 -- claims file X --> L
    L --> M[One merge at a time]
    M --> V[Verifier walks the app]
    V -->|blockers| O
```

## Headliners

| | |
|---|---|
| :gun: **LLM Orchestra** | Bind planner / coder / reviewer. `/orchestra`, `/icm`, `/form`, `/qa`. Live in `plugins/llm-orchestra`. |
| :cyclone: **Swarmstorm** | Parallel workers, verifiers on the running app, peer-to-peer file locks. Live in `plugins/swarmstorm`. |
| :file_folder: **ICM Architect** | Folder structure as agent architecture. Resumable pipelines that a cold agent can walk. Vendored into both headliners. |

## AntiGem workspace (new Dec 2026)

Ported from [SantoshKurmi/antigem](https://github.com/SantoshKurmi/antigem) and
[deepseek-ai/dsh-superagent-prototype](https://github.com/deepseek-ai/dsh-superagent-prototype).
Independent Python/Swift-free implementations; Android/Termux parts stay on the phone.

| Plugin | What it does |
|--------|--------------|
| [checkpoints](https://github.com/romangalaxys10-spec/zcode-checkpoints) | AntiGem shadow-git checkpoints: snapshot, diff, restore. Project `.git` untouched |
| [jarvis-tasks](https://github.com/romangalaxys10-spec/zcode-jarvis-tasks) | AntiGem Jarvis task grammar: delegate, track running/needs-approval/done, never wait in-turn. Wired to inbox + voice |
| [agent-relay](https://github.com/romangalaxys10-spec/zcode-agent-relay) | Detect and one-shot-ask claude / codex / opencode. Antigravity detect-only |
| [miniapps](https://github.com/romangalaxys10-spec/zcode-miniapps) | Scaffold, validate and pack AntiGem mini apps (`.agapp`) from the Mac. Unsigned zip |
| [notes](https://github.com/romangalaxys10-spec/zcode-notes) | AntiGem Notes & To-dos: persistent notes and checklists the agent searches and edits |
| [attention-inbox](https://github.com/romangalaxys10-spec/zcode-attention-inbox) | Human-in-the-loop queue of approvals and questions. Pairs with phone-bridge |
| [repo-superagent](https://github.com/romangalaxys10-spec/zcode-repo-superagent) | Team GitHub agent: `@superagent` from an allowlist, worktree brief, human ships. Default dry-run (dsh-superagent) |
| [cloud-env](https://github.com/romangalaxys10-spec/zcode-cloud-env) | Per-repo tmux environment that outlives ZCode. Optional SSH host. Needs tmux |
| [net-inspector](https://github.com/romangalaxys10-spec/zcode-net-inspector) | Who is the agent talking to: lsof/nettop of MCP/agent processes. Not a TLS MITM |
| [android-phone](https://github.com/romangalaxys10-spec/zcode-android-phone) | ADB control of a real Android phone: tap, type, screenshot, UI tree. AntiGem not required on the phone |
| [stitch-ui](https://github.com/romangalaxys10-spec/zcode-stitch-ui) | Google Stitch UI design MCP preset. Set STITCH_API_KEY in the environment |
| [jarvis-voice](https://github.com/romangalaxys10-spec/zcode-jarvis-voice) | Spoken Jarvis updates on macOS via `say`. Pairs with jarvis-tasks. No wake word |

## Productivity

| Plugin | What it does |
|--------|--------------|
| [token-alarm](https://github.com/romangalaxys10-spec/zcode-token-alarm) | Never miss a time-limited free-token window: window state machine, phone alert, burn-list for the open window |
| [prefs-memory](https://github.com/romangalaxys10-spec/zcode-prefs-memory) | Persistent user preferences injected into every session automatically via a SessionStart hook |
| [live-desk](https://github.com/romangalaxys10-spec/zcode-live-desk) | Read-only local web desk: watch live sessions, conversations and today's token burn (Mika-style task desk) |
| [task-to-skill](https://github.com/romangalaxys10-spec/zcode-task-to-skill) | Turns finished tasks into parametrized skills: capture what worked, gotchas and parameters, evidence-verified |
| [site-playbooks](https://github.com/romangalaxys10-spec/zcode-site-playbooks) | Per-site playbooks for browser agents: quirks, login flows, anti-bot behavior; lookup, lint and community additions |
| [mika-bridge](https://github.com/romangalaxys10-spec/zcode-mika-bridge) | Hand tasks to Mika on your Android phone from ZCode over adb or LAN; wraps Mika's official computer-access CLI (Apache-2.0) |
| [night-shift](https://github.com/romangalaxys10-spec/zcode-night-shift) | Overnight batch runner: safe ops run under your policy, risky ops park with a reason, morning digest |
| [plan-forecaster](https://github.com/romangalaxys10-spec/zcode-plan-forecaster) | Reset-aware quota forecasting: will a task of N tokens fit before your plan resets |
| [last-mile](https://github.com/romangalaxys10-spec/zcode-last-mile) | Kills the "last 20%": scans an almost-finished project for unfinished edges and closes them, one commit per item |
| [context-forge](https://github.com/romangalaxys10-spec/zcode-context-forge) | Session hygiene for long builds: handoff briefs, codebase-derived conventions, refreshable state |
| [beginner-pilot](https://github.com/romangalaxys10-spec/zcode-beginner-pilot) | Guided mode for beginners: the agent narrates every step in plain language and builds a re-readable notebook |
| [skill-curator](https://github.com/romangalaxys10-spec/zcode-skill-curator) | Discover, search, audit, dedupe, install and remove skills and plugins from a local catalog |
| [skill-example-gen](https://github.com/romangalaxys10-spec/zcode-skill-example-gen) | Turns any SKILL.md into worked examples and stdlib smoke tests, appended without touching the original |
| [session-fork](https://github.com/romangalaxys10-spec/zcode-session-fork) | Fork any session at any turn into a new branch: ids remapped, automatic store backup, desktop-side implementation of zai-org/feedback#1313 |
| [phone-bridge](https://github.com/romangalaxys10-spec/zcode-phone-bridge) | Task completion pings to your phone over your own Telegram bot; outbound-only, no inbound control channel |
| [launchpad](https://github.com/romangalaxys10-spec/zcode-launchpad) | Turns recent commits into launch content: changelog, blog draft, X thread, LinkedIn, Reddit, Product Hunt copy |
| [smm-pilot](https://github.com/romangalaxys10-spec/zcode-smm-pilot) | Marketing/SMM automation: brand intake, 2-week calendar, per-platform drafts in your voice; nothing posts without explicit human approval |
| [supra-ig](https://github.com/romangalaxys10-spec/zcode-supra-ig) | SUPRA Instagram human-ops + Tengiz outreach for `@supra.smm`: never auto-type the password, never headless-login, no bursts, deposits wedge |

## Vibe coding

| Plugin | What it does |
|--------|--------------|
| [mcp-doctor](https://github.com/romangalaxys10-spec/zcode-mcp-doctor) | Diagnoses and fixes MCP configs across clients; probes every server with a real handshake |
| [config-sync](https://github.com/romangalaxys10-spec/zcode-config-sync) | One canonical provider/MCP config rendered into every harness format, dry-run diffs, env var names only |
| [free-route](https://github.com/romangalaxys10-spec/zcode-free-route) | Latency scoreboard for model endpoints: probes, EWMA history, ranked table, failover notes |
| [swarm](https://github.com/romangalaxys10-spec/zcode-swarm) | Parallel fan-out refactoring: one worktree and one agent per slice, only test-verified branches merge |
| [usage-dashboard](https://github.com/romangalaxys10-spec/zcode-usage-dashboard) | Token and cost dashboard from ZCode's own rollout logs, per day, session and model |
| [ui-polish](https://github.com/romangalaxys10-spec/zcode-ui-polish) | Design-mirror pass that fixes bad AI frontend output against a real design system |
| [pixel-review](https://github.com/romangalaxys10-spec/zcode-pixel-review) | Visual regression gate: pixel-diffs before/after screenshots and blocks broken "done" claims |
| [roast-my-app](https://github.com/romangalaxys10-spec/zcode-roast-my-app) | Brutal but fair 1-5 app review across six dimensions with a shareable scorecard |
| [root-cause](https://github.com/romangalaxys10-spec/zcode-root-cause) | Debug-loop breaker: falsifiable repro, bisection, hypothesis-tested root cause, max 3 fix attempts |
| [ship-audit](https://github.com/romangalaxys10-spec/zcode-ship-audit) | Pre-launch gate: secrets, env completeness, debug flags, leaks; FAIL/WARN/PASS report |
| [privacy-scan](https://github.com/romangalaxys10-spec/zcode-privacy-scan) | Pre-send gate for secrets and PII in payloads, with redaction suggestions and a self-test mode |
| [dep-pin](https://github.com/romangalaxys10-spec/zcode-dep-pin) | Dependency honesty gate: verifies packages exist on npm/PyPI and versions are real before imports land |
| [git-story](https://github.com/romangalaxys10-spec/zcode-git-story) | Conventional commits with real intent, PR descriptions, weekly "what I built" digest |
| [prompt-lab](https://github.com/romangalaxys10-spec/zcode-prompt-lab) | A/B harness for prompts and skills: fixtures, fresh subagents per variant, rubric-scored verdict |
| [smart](https://github.com/romangalaxys10-spec/zcode-smart) | Smart Mode v2: GVS5H ledger orchestration with 10 research-backed enhancements as a drop-in /smart command; pairs with the LLM Orchestra doc for multi-model dispatch |
| [fast](https://github.com/romangalaxys10-spec/zcode-fast) | Fast mode speed protocol: one bash call, one line back, shortcut scripts with fable corpus recording, smart escalation clause |
| [fable](https://github.com/romangalaxys10-spec/zcode-fable) | Self-improving experience layer: fable-family session retrieval, Laya triage + Headroom compression, /smart routing, ViMax/AI4Animation/Remotion video engines (vendored components attributed) |
| [skydive](https://github.com/romangalaxys10-spec/zcode-skydive) | Full end-to-end Open Skydive desktop control: observe, locate (Valen-Decision), decide, annotate, approved actions; voice/text, local OCR, click gate (Apache-2.0) |
| [ax](https://github.com/romangalaxys10-spec/zcode-ax) | Always-on Google AX Agent Executor: Task / Workspace / Gateway / Model, kubectl-shaped CLI, sandboxed agent workloads at scale (Apache-2.0) |


## Multi-model + swarm (Dec 2026)

| Plugin | What it does |
|--------|--------------|
| [llm-orchestra](https://github.com/romangalaxys10-spec/zcode-plugin-hub/tree/main/plugins/llm-orchestra) | Antigravity-style role routing: one model plans, one writes code, one reviews/QA. Generative UI form (`/form`, `/qa`). ICM Pipeline (`/icm`). Session dispatch on models already in ZCode; optional API providers. v0.3.0 |
| [swarmstorm](https://github.com/romangalaxys10-spec/zcode-plugin-hub/tree/main/plugins/swarmstorm) | Swarmstorm (Ovich, MIT) vendored for ZCode: parallel workers, verifiers on the running app, boards, prototypes. Skills flattened. ICM + orchestra router embedded. v2.4.74 |
| [swarm](https://github.com/romangalaxys10-spec/zcode-swarm) | `/swarm` launcher: Swarmstorm primary; local worktree partition as fallback when the board CLI is missing |
| [plugin-update-watch](https://github.com/romangalaxys10-spec/zcode-plugin-update-watch) | Safe plugin updater: upstream diffs before applying, validation after, rollback refs on failure |

## Research

| Plugin | What it does |
|--------|--------------|
| [deep-research](https://github.com/romangalaxys10-spec/zcode-deep-research) | Multi-source research automation: sub-question fan-out, triangulated contradictions, verdict-first cited brief |

## Security & reverse engineering

| Plugin | What it does |
|--------|--------------|
| [rea](https://github.com/romangalaxys10-spec/zcode-rea) | Reverse engineer anything with agents: REA's MCP (morluto/rea, MIT) in ZCode for binaries, JS/Electron apps, .NET, ELF/GPU objects and websites, evidence-first workflow, pinned dep, readiness gates |

## More from us

| Plugin | What it does |
|--------|--------------|
| [memecoin-kill-relay](https://github.com/romangalaxys10-spec/memecoin-kill-relay) | Kill-first memecoin screening relay, five stages, one veto kills. Based on an X.com post, not verified or personally tested |
| [claude-optimizer](https://github.com/romangalaxys10-spec/zcode-claude-optimizer) | Claude Code env-var optimization wrapper for ZCode Desktop: timeouts, feature flags, telemetry off, concurrency tweaks |
| [teamlead](https://github.com/romangalaxys10-spec/zcode-teamlead) | One session operates, supervises and manages your other sessions: assign goals, poll status, redirect drift |

## Install any of these in 3 steps

1. Clone or download the plugin repo to a folder on your machine.
2. In ZCode: **Plugin Marketplace -> Add -> Add Plugin Marketplace**, paste that folder path.
3. Open the market and click **Install** on the plugin.

Every repo has a root `marketplace.json`, so the folder itself is the marketplace.

## License

Each plugin is MIT licensed in its own repo. This index: MIT.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>
