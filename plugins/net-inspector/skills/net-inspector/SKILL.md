---
name: net-inspector
description: Live view of what agent/MCP processes are talking to. Use when an MCP server hangs, when the user asks "what is the agent calling", or when you need to know which process owns a port. Stdlib + lsof/nettop; NOT a TLS MITM, it cannot show request bodies.
---

# Net Inspector

Port of AntiGem's netcap + Diagnostics HUD workflow (`user_docs/14`).
The Go netcap (gvisor) is not ported; this is a Python stdlib wrapper
around macOS system tools instead.

## Honest limits (state these whenever you report)

- This is a socket inventory, not a TLS MITM. You see
  `pid + process + local/remote address + state`. You never see request
  or response bodies.
- For MCP servers on stdio (pipes, not sockets) there is no HTTP to see.
  `tail-log` on the server's JSONL log is the honest substitute.
- `lsof` on other users' processes may need sudo; without it you only
  see your own.

## Script

`scripts/net.py` (stdlib only).

```bash
# Everything agent/MCP-ish, one table
python3 scripts/net.py snapshot

# Who listens or connects on a port
python3 scripts/net.py whois-port --port 8080

# Tail a JSONL/ndjson URL log (e.g. an MCP server's debug log)
python3 scripts/net.py tail-log --path /tmp/foo.mcp.ndjson --lines 50

# Unique URLs from recent ZCode rollout logs
python3 scripts/net.py urls --since 5m

# What are the :443/:80 remotes, with reverse-DNS guesses
python3 scripts/net.py explain
```

## Workflow

1. `snapshot` first. Table: `PID PROC LOCAL REMOTE STATE`.
2. If a specific port is suspect, `whois-port --port N` for the owning
   pid and its full command line.
3. For a hung MCP server:
   - If it is an HTTP/SSE server: `whois-port` on its port, then
     `explain` to see what it is connected to.
   - If it is stdio: find its log file and `tail-log --path F`.
4. `urls --since 5m` when you want a deduplicated list of what the
   agent itself has fetched from rollout logs.
5. `explain` for a host-by-host narrative of open :443/:80 connections.

## Output format

Report as a compact table, then one line per interesting remote with
the `explain` note (known host, reverse DNS, or HTTPS-only). Always end
with the limits paragraph above when the user asked "what did the agent
send".

Exit codes: 0 ran ok, 1 bad args or missing file, 2 lsof missing.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
