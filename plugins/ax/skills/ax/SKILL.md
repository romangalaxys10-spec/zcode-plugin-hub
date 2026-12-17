---
name: ax
description: "Always-on Google AX (Agent Executor) — declare and run sandboxed agent workloads at scale (Task / Workspace / Gateway / Model, kubectl-shaped CLI). Use when the user types /ax, mentions AX, Agent Executor, or wants to create/resume/ssh/suspend agent tasks, start a local cluster, or write ax.io/v1alpha1 YAML. Wraps google/ax (Apache-2.0). Docker/OrbStack/Colima required for ax local start; the CLI itself always works."
---

# AX — Agent Executor (always-on)

Google's open agentic orchestration runtime. Declare an agentic task with
workspaces and model specs; AX sandboxes it, wires the workspace, and runs it
at scale. kubectl-shaped. **Heavy development, breaking changes before v1.**
Wraps [google/ax](https://github.com/google/ax) (Apache-2.0). Not a Google product.

This skill is always-on. You do not need to be asked. When the user says
"create an ax task", "start the local cluster", "ssh into the agent", or
writes `apiVersion: ax.io/v1alpha1`, use this skill.

## Doctor first

```
python3 /Users/d/.zcode/skills/ax/scripts/doctor.py
```

or: `~/.ax/bin/ax version`

`ax` CLI always works. `ax local start` needs a rootful Linux container engine
(Docker, OrbStack, or Colima) with ~4 CPU / 8 GB free. **This Mac has no Docker
on PATH** — local cluster is unavailable until one is installed. Remote or
`--server` mode still works if the user has a cluster.

## Install (already on this Mac)

`ax` v0.4.0 lives at `~/.ax/bin/ax`. If a new machine needs it, download the
installer from the GitHub releases page, read it, then run it (writes only to
`~/.ax/bin`). Do not pipe a remote script straight into a shell.

## Start local (needs Docker / OrbStack / Colima)

```bash
ax local start     # kind + Agent Substrate + ax-server (~3 min first run)
ax local status
ax local stop      # keep state
ax local delete    # destroy
```

If `ax local start` says OrbStack / Docker Desktop / Colima is missing, say so
and stop. Do not invent a cluster.

## The four kinds (ax.io/v1alpha1)

| Kind | For |
|------|-----|
| `Task` | Run untrusted agent code in an isolated sandbox (CPU/mem limits) |
| `Workspace` | Pre-wire Git repos, MCP servers, skill packages; profile image |
| `Model` | Which LLM the platform itself uses; creds from a K8s Secret |
| `Gateway` | Which hosts an agent can reach; inject creds without the agent seeing them |

Multi-document YAML. Create with `ax create -f task.yaml` (file, URL, or stdin).

```yaml
apiVersion: ax.io/v1alpha1
kind: Gateway
metadata:
  name: github
spec:
  egress:
    - https:
        hostnames: ["github.com"]
---
apiVersion: ax.io/v1alpha1
kind: Workspace
metadata:
  name: golang
spec:
  profile:
    image: "ghcr.io/my-org/my-coding-agent@sha256:..."
  setup:
    gateway: { name: github }
    git:
      - repo: https://github.com/golang/go.git
        ref: "my-fix"
    files:
      - path: "AGENTS.md"
        content: |
          - Run `go test` to ensure that tests are passing.
          - Do not modify the public API.
---
apiVersion: ax.io/v1alpha1
kind: Task
metadata:
  name: test
spec:
  goal:
    text: "Fix what's broken please."
  workspace:
    name: golang
  debug: true
```

## Everyday CLI (always available)

```bash
export PATH="$HOME/.ax/bin:$PATH"
ax create -f examples/simple.yaml
ax resume task simple-task
ax get tasks
ax describe task simple-task
ax ssh simple-task -- ls -la /workspace
ax suspend task simple-task
ax delete task simple-task
ax get workspaces
ax get gateways
ax get models
ax ctx
ax version
```

Global: `-a atespace`, `-n namespace` (default `ax-system`), `--context`,
`--server`, `--trace`.

## Hard rules

- `debug: true` before promising `ax ssh`.
- New tasks start **Suspended**; `resume` schedules the actor. First resume
  waits for workspace init (git clone) and may outlive the CLI — `ax get tasks`
  is the truth.
- Never `ax delete` without the user naming the task.
- Never put API keys in the Task spec; use a Gateway + Model Secret so the key
  stays out of the sandbox.
- Images are pinned by digest.
- If docker is missing, do not pretend `ax local start` will work.
- AX Studio (optional UI): github.com/agentexecutor/studio — mention, do not
  install unless asked.

## Left sidebar / always-on

This skill lives at `~/.zcode/skills/ax` (left-sidebar personal skill) and is
mirrored in the `ax` plugin. `~/AGENTS.md` loads it every session. If the user
asks for a visual panel, that is AX Studio, not this skill.
