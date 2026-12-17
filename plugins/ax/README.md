# AX — Agent Executor for ZCode

Always-on [google/ax](https://github.com/google/ax) (Apache-2.0, 15k+ stars) in ZCode:
declare sandboxed agent workloads as `Task` / `Workspace` / `Gateway` / `Model`
YAML and run them with the kubectl-shaped `ax` CLI. Left-sidebar personal skill
at `~/.zcode/skills/ax`, mirrored here. Not a Google product.

## What you get

| Kind | For |
|------|-----|
| Task | Untrusted agent code in an isolated sandbox |
| Workspace | Pre-wired Git, MCP servers, skills; profile image |
| Model | Platform LLM; creds from a K8s Secret |
| Gateway | Egress allow-list; inject creds without the agent seeing them |

`ax local start` needs Docker / OrbStack / Colima. The CLI always works
(`~/.ax/bin/ax`). This Mac has no Docker, so the local cluster is unavailable
until one is installed — the skill will not pretend otherwise.

## Install

1. Clone or download this repo to a folder.
2. In ZCode: **Plugin Marketplace → Add → Add Plugin Marketplace**, paste that folder path.
3. Install *AX — Agent Executor*. The personal skill at `~/.zcode/skills/ax` is the always-on left-sidebar entry.
4. `/ax` for the doctor.

CLI already at `~/.ax/bin/ax` (v0.4.0). If a new machine needs it, download the
installer from Google/AX releases, read it, then run it.

## Try it

```
/ax
```

Then: *write a Task + Workspace + Gateway that clones github.com/google/ax and runs go test*, or *ax get tasks*.

## Always-on

`~/AGENTS.md` loads the skill every session. SessionStart hook (`hooks/hooks.json`) injects a short reminder.

## License

MIT for this wrapper. AX is Apache-2.0, (c) Google. Not affiliated with Google.

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>
