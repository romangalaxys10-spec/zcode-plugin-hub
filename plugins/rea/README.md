# REA: Reverse Engineer Anything for ZCode

Brings [REA](https://github.com/morluto/rea) (MIT, 448k stars) into ZCode: one
MCP server that lets the agent inspect native binaries, JavaScript and Electron
apps, .NET assemblies, Go and GPU code objects, and websites, then explain how
a feature works with the evidence behind it.

This plugin wraps REA's official `rea-agents` npm package. It ships no REA code
itself; it registers the MCP server, adds an evidence-first workflow skill, and
a readiness checker. Not affiliated with the REA project.

## Why

"See a feature you like. Understand how it works." Until now that meant juggling
Hopper or Ghidra by hand. REA points the agent at the target and returns the
trace, modules and references; the agent explains it, and on request builds and
tests an equivalent feature in your project.

## How it works

| Piece | What it does |
|-------|--------------|
| MCP server | Registers REA (`rea-agents@6.8.0`, pinned for supply-chain safety) into ZCode |
| `/rea` command | Readiness check, then the investigate-and-port workflow |
| Readiness checker | Node version vs REA's requirement, npx, native engines found, pin drift vs npm |
| Skill | Route table (JS/Electron static needs no engine; native needs Hopper/Ghidra/IDA/Kuna), evidence rules, redaction rules |

## Install

1. Clone or download this repo to a folder.
2. In ZCode: Plugin Marketplace -> Add -> Add Plugin Marketplace, paste that folder path.
3. Install *REA: Reverse Engineer Anything*, then restart ZCode so the MCP server starts.

## Try it

```
/rea
```

Expected: a readiness report. If Node is below REA's requirement you will see
exactly that (REA needs Node >= 22.23.4, 24.22.1+, or 26.12.1+). Then:

```
/rea /Applications/SomeApp.app "how does its export feature work"
```

Expected: an evidence-cited explanation of the mechanism, unknowns called out,
and optionally an implementation in your project.

## Requirements

- Node.js >= 22.23.4 (or 24.22.1+, 26.12.1+) and npm
- Static JS/Electron, .NET, Go, GPU and website analysis: no extra engine
- Native binary analysis: Hopper, Ghidra, IDA or Kuna installed (the checker reports what it finds)

## Legal

Analyze only software you own or are authorized to test. The skill enforces
redaction of secrets found during inspection and declines DRM-circumvention or
license-bypass requests. Respect the analyzed software's license when porting
behavior; the workflow describes mechanisms, it does not paste decompiled code.

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT. REA itself is MIT, (c) the REA authors; this wrapper only references and
configures it.
