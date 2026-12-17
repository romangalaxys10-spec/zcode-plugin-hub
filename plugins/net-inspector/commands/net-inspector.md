---
description: See what agent/MCP processes are talking to (sockets, ports, URLs)
allowed-tools: Bash, Read, Grep
argument-hint: snapshot | whois-port <N> | tail-log <file> | urls [--since 5m] | explain
---

Invoke the `net-inspector` skill with this input: **$ARGUMENTS**

Empty args: run `snapshot` and `explain`, then report the table plus the
limits paragraph (no TLS bodies, stdio MCP has no HTTP to see).
