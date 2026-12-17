# Net Inspector

Live view of what agent/MCP processes are talking to, without a kernel hook.

> **Attribution**: ports AntiGem's netcap + Diagnostics HUD workflow
> ([SantoshKurmi/antigem](https://github.com/SantoshKurmi/antigem),
> user_docs/14). AntiGem's Go netcap runs gvisor on Android to MITM
> plaintext traffic. This plugin deliberately does NOT port that (too
> heavy); it is an independent Python stdlib wrapper around macOS system
> tools instead.

## Why

When an MCP server hangs or an agent starts calling unexpected hosts, the
first question is "what is actually on the wire right now". AntiGem
answers it on the phone with gvisor. On a Mac you usually eyeball
Activity Monitor or `lsof` by hand. This plugin makes the standard move
scripted and report-shaped: filter sockets to the agent processes, guess
what each remote host is, and pull recent URLs out of rollout logs.

## How it works

| Piece | What it does |
|-------|--------------|
| `snapshot` | `lsof -i -P -n`, filtered to node/python/bun/deno/codex/claude/opencode/agy/zcode/Electron; prints PID, PROC, LOCAL, REMOTE, STATE. Appends `nettop -P -L 1` lines when available |
| `whois-port --port N` | owning pid + full command line for whatever holds a port |
| `tail-log --path F` | tails a JSONL/ndjson log and extracts the url fields, line-numbered |
| `urls --since 5m` | unique http(s) URLs from `~/.zcode/cli/rollout` files touched in the window |
| `explain` | for each open `:443`/`:80` socket, the process plus a guess from a known-host table or reverse DNS |

## Install

Option A, self-installable marketplace:

1. This folder is already under `~/.zcode/workspace/default/plugins/net-inspector`.
2. Plugin Marketplace, Add, Add Plugin Marketplace, paste that folder path, Install.

Option B, manual: copy the folder into your ZCode `plugins/` directory.

## Try it

```bash
/net-inspector snapshot
/net-inspector whois-port 8080
/net-inspector urls --since 5m
```

Expected: a socket table, then the owner of port 8080 with its command
line, then a deduped URL list. Every reply includes the limits paragraph.

## Requirements

- macOS (or Linux) with `lsof` on PATH
- `nettop` optional (macOS only; skipped silently when missing)
- Python 3 (stdlib only)

## Limits

- Not a TLS MITM. You never see request or response bodies.
- stdio MCP servers open no sockets; their traffic is invisible here.
  Use `tail-log` on the server's own JSONL log instead.
- `lsof` without sudo only shows your own processes.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT. See LICENSE.
