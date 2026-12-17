---
name: rea
description: Reverse engineer applications and binaries with REA. Use when the user wants to understand how a feature of an app, binary, or website works without source code, inspect a native binary or Electron/JS app, or port a behavior into their own project. Evidence-first: findings come with the evidence behind them. Only analyze software you own or are authorized to test.
---

# REA: Reverse Engineer Anything

Wraps [morluto/rea](https://github.com/morluto/rea) (MIT). The plugin registers
REA's MCP server (`rea-agents`), so REA tools are available in this session.
Full docs: [rea.tools](https://rea.tools/) and the upstream
[installation guide](https://github.com/morluto/rea/blob/main/docs/getting-started/installation.md).

## Readiness first

Run the checker before the first analysis of a session:

```
python3 skills/rea/scripts/rea_check.py
```

It reports: Node version vs REA's requirement (22.23.4+, 24.22.1+, or 26.12.1+),
npx availability, native analysis engines found on PATH (Hopper, Ghidra, IDA,
Kuna), and the pinned `rea-agents` version. Fix what it flags before promising
results: static JavaScript analysis needs no native engine, native binaries do.

## Choosing the route

| Target | Route | Engine needed |
|--------|-------|---------------|
| Website behavior | REA MCP tools for websites | none |
| JS/Electron app | static JS analysis on the app directory or extracted ASAR | none |
| .NET assembly | REA MCP tools for .NET | none |
| Native binary (Mach-O/ELF/PE) | REA MCP tools via provider | Hopper, Ghidra, IDA or Kuna installed |
| Go/GPU/ELF layout facts | REA built-in static inspection | none |

Pick the no-engine route when one exists; offer to install Hopper only with the
user's explicit approval (upstream setup can do it).

## Workflow

1. SCOPE: one sentence on what behavior the user wants explained or ported, and
   which app/binary/site implements it. Locate the target on disk (desktop
   installations: let REA's bounded inspection find candidates).
2. INSPECT via REA MCP tools. Ask for the feature's trace, not the whole app.
3. VERIFY EVIDENCE: every claim in the final answer must cite the evidence REA
   returned (module, function, reference). If evidence is thin, say so and
   probe once more rather than speculate.
4. PORT (if asked): implement the equivalent in the user's project, then test
   it against the observed behavior. Clean-room the mechanism: describe
   behavior, do not paste decompiled code wholesale; mind the target app's
   license.
5. REPORT: what the feature does, how it works, evidence pointers, unknowns,
   and (if built) test results.

## Hard rules

- Only analyze software the user owns or is explicitly authorized to test. No
  DRM circumvention, no license bypass, no malware analysis requests that are
  really weaponization requests. Decline and say why.
- Never ship credentials, session tokens or personal data found during
  inspection into reports; redact like privacy-scan would.
- The MCP server is pinned (`rea-agents@6.8.0`). Upstream moves fast; bump the
  pin deliberately (README shows where) and rerun the readiness check.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
