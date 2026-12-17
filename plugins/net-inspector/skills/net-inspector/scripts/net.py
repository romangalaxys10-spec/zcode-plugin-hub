#!/usr/bin/env python3
"""net.py - live view of what agent/MCP processes are talking to.

Stdlib-only wrapper around macOS system tools (lsof, nettop, ps).
NOT a TLS MITM: it shows connections, not request bodies.

Exit codes:
  0  ran ok (even if zero connections matched)
  1  bad arguments, missing file, or parse problem
  2  required system tool missing (lsof)
"""

import argparse
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

INTERESTING = [
    "node", "python", "bun", "deno",
    "codex", "claude", "opencode", "agy", "zcode",
    "electron",
]

URL_RE = re.compile(r"https?://[^\s\"'\\)\]\}>]+")
KNOWN_HOSTS = {
    "api.github.com": "GitHub API",
    "github.com": "GitHub",
    "api.anthropic.com": "Anthropic API",
    "console.anthropic.com": "Anthropic",
    "api.openai.com": "OpenAI API",
    "registry.npmjs.org": "npm registry",
    "registry.yarnpkg.com": "Yarn registry",
    "api.openai.com": "OpenAI API",
    "openai.com": "OpenAI",
    "huggingface.co": "Hugging Face",
    "api.huggingface.co": "Hugging Face API",
    "api.openrouter.ai": "OpenRouter",
    "z.ai": "Z.ai",
    "api.z.ai": "Z.ai API",
    "api.sentence-transformers.de": "sentence-transformers.de",
    "api.mistral.ai": "Mistral API",
    "dashscope.aliyuncs.com": "Alibaba DashScope (Qwen)",
    "api.coze.com": "ByteDance Coze",
    "api.zhipu.ai": "Zhipu API",
    "api.deepseek.com": "DeepSeek API",
    "google.com": "Google",
    "accounts.google.com": "Google accounts",
    "chat.openai.com": "OpenAI ChatGPT",
}


def run(cmd, timeout=30):
    """Run a command, return (rc, stdout). Returns (127, '') if missing."""
    exe = cmd[0]
    if shutil.which(exe) is None:
        return 127, ""
    try:
        p = subprocess.run(
            cmd, capture_output=True, text=True, timeout=timeout,
        )
        return p.returncode, p.stdout + p.stderr
    except subprocess.TimeoutExpired:
        return 124, ""
    except OSError:
        return 127, ""


def is_interesting(name):
    low = name.lower()
    return any(k in low for k in INTERESTING)


def parse_lsof(name):
    """Parse `lsof -i -P -n` lines into connection dicts."""
    out = []
    for line in name.splitlines():
        fields = line.split()
        if len(fields) < 9 or fields[0] == "COMMAND":
            continue
        if fields[4] not in ("IPv4", "IPv6"):
            continue
        node = fields[8]
        addr = " ".join(fields[9:]) if len(fields) > 9 else node
        if node not in ("TCP", "UDP"):
            continue
        state_m = re.search(r"\((\w+)\)", addr)
        state = state_m.group(1) if state_m else ""
        addr_core = re.sub(r"\(.*\)$", "", addr).strip()
        local, remote = addr_core, ""
        if "->" in addr_core:
            local, remote = addr_core.split("->", 1)
        out.append({
            "pid": fields[1],
            "proc": fields[0],
            "type": node,
            "local": local,
            "remote": remote,
            "state": state,
        })
    return out


def print_table(rows, header):
    widths = [len(h) for h in header]
    str_rows = []
    for r in rows:
        cells = [str(c) for c in r]
        str_rows.append(cells)
        for i, c in enumerate(cells):
            widths[i] = max(widths[i], len(c))
    print("  ".join(h.ljust(widths[i]) for i, h in enumerate(header)))
    for cells in str_rows:
        print("  ".join(c.ljust(widths[i]) for i, c in enumerate(cells)))


def cmd_snapshot(args):
    rc, out = run(["lsof", "-i", "-P", "-n"])
    if rc == 127:
        print("ERROR: lsof not found on PATH. This tool needs lsof.", file=sys.stderr)
        return 2
    rows = []
    for c in parse_lsof(out):
        if is_interesting(c["proc"]) and c["type"] == "TCP":
            remote = c["remote"] if c["remote"] else "-"
            rows.append([c["pid"], c["proc"], c["local"], remote, c["state"] or "-"])
    rows.sort(key=lambda r: (r[1], r[0], r[3]))
    if rows:
        print_table(rows, ["PID", "PROC", "LOCAL", "REMOTE", "STATE"])
    else:
        print("No TCP connections from interesting agent/MCP processes.")
    # Supplementary: nettop per-socket view if present (best effort, not parsed).
    if shutil.which("nettop"):
        rc2, out2 = run(["nettop", "-P", "-L", "1"], timeout=60)
        if rc2 == 0 and out2.strip():
            hits = [
                ln for ln in out2.splitlines()
                if any(k in ln.lower() for k in INTERESTING)
            ]
            print("\nnettop -P -L 1 (lines mentioning agent/MCP processes):")
            if hits:
                for ln in hits[:40]:
                    print("  " + ln)
            else:
                print("  (none)")
        else:
            print("\nnettop present but produced no parseable output; skipping.")
    return 0


def cmd_whois_port(args):
    rc, out = run(["lsof", "-i", ":" + str(args.port), "-P", "-n"])
    if rc == 127:
        print("ERROR: lsof not found on PATH.", file=sys.stderr)
        return 2
    rows = parse_lsof(out)
    if not rows:
        print(f"No process found on port {args.port}.")
        return 0
    seen = set()
    for c in rows:
        if (c["pid"], c["state"]) in seen:
            continue
        seen.add((c["pid"], c["state"]))
        role = "LISTENING" if c["state"] == "LISTEN" else c["state"] or "connected"
        print(f"pid {c['pid']}  {c['proc']}  {role}  ({c['type']})")
        pids = sorted({c["pid"] for c in rows})
        for pid in pids:
            rcc, outc = run(["ps", "-p", pid, "-o", "command="])
            if rcc == 0 and outc.strip():
                print(f"    command: {outc.strip()}")
        break
    return 0


def cmd_tail_log(args):
    path = Path(args.path).expanduser()
    if not path.is_file():
        print(f"ERROR: not a file: {path}", file=sys.stderr)
        return 1
    lines = path.read_text(errors="replace").splitlines()
    tail = lines[-args.lines:] if len(lines) > args.lines else lines
    print(f"{len(tail)} of {len(lines)} lines from {path}")
    url_keys = ("url", "uri", "request_url", "href", "resource")
    for i, ln in enumerate(tail, start=len(lines) - len(tail) + 1):
        try:
            obj = json.loads(ln)
        except (json.JSONDecodeError, ValueError):
            print(f"{i}: [non-json] {ln[:200]}")
            continue
        url = None
        if isinstance(obj, dict):
            for k in url_keys:
                v = obj.get(k)
                if isinstance(v, str) and v.startswith("http"):
                    url = v
                    break
            if url is None and isinstance(obj.get("request"), dict):
                v = obj["request"].get("url")
                if isinstance(v, str):
                    url = v
        ts = None
        if isinstance(obj, dict):
            for k in ("ts", "time", "timestamp", "@timestamp"):
                if k in obj:
                    ts = obj[k]
                    break
        if url:
            print(f"{i}: {url}  (ts={ts})" if ts is not None else f"{i}: {url}")
        else:
            print(f"{i}: [no url field] {ln[:160]}")
    return 0


def parse_since(text):
    m = re.fullmatch(r"(\d+)([smhd])", text.strip())
    if not m:
        print(f"ERROR: --since must look like 30s, 5m, 2h or 1d (got {text!r})", file=sys.stderr)
        raise SystemExit(1)
    n, unit = int(m.group(1)), m.group(2)
    return n * {"s": 1, "m": 60, "h": 3600, "d": 86400}[unit]


def cmd_urls(args):
    since_s = parse_since(args.since)
    root = Path(args.dir).expanduser()
    if root.is_file():
        files = [root]
    elif root.is_dir():
        files = sorted(set(
            list(root.rglob("*.jsonl")) + list(root.rglob("*.json"))
        ))
    else:
        print(f"ERROR: no such file or directory: {root}", file=sys.stderr)
        return 1
    cutoff = time.time() - since_s
    urls = []
    seen = set()
    for f in files:
        try:
            if f.stat().st_mtime < cutoff:
                continue
            for line in f.read_text(errors="replace").splitlines():
                for u in URL_RE.findall(line):
                    if u not in seen:
                        seen.add(u)
                        urls.append(u)
        except OSError:
            pass
    tail = urls[-args.limit:]
    print(f"{len(urls)} unique URLs in files touched in the last {args.since}; showing last {len(tail)}:")
    for u in tail:
        print(u)
    if not urls:
        print("(none found; rollout dir may not exist yet or files are older than --since)")
    return 0


def cmd_explain(args):
    rc, out = run(["lsof", "-i", "-P", "-n"])
    if rc == 127:
        print("ERROR: lsof not found on PATH.", file=sys.stderr)
        return 2
    conns = []
    for c in parse_lsof(out):
        if c["type"] != "TCP" or not c["remote"]:
            continue
        port = c["remote"].rsplit(":", 1)[-1]
        if port in ("443", "80"):
            host = c["remote"].rsplit(":", 1)[0]
            conns.append((c["proc"], c["pid"], c["state"], host, port))
    if not conns:
        print("No established or listening :443 / :80 TCP sockets found.")
        return 0
    # Group by (proc, host, port) and reverse-DNS each host once.
    hostnames = {}
    for _, _, _, host, _ in conns:
        if host in hostnames or host in KNOWN_HOSTS:
            continue
        try:
            hostnames[host] = socket.gethostbyaddr(host)[0]
        except (socket.error, OSError):
            hostnames[host] = None
    lines = []
    for proc, pid, state, host, port in conns:
        name = hostnames.get(host)
        guess = KNOWN_HOSTS.get(name) or KNOWN_HOSTS.get(host)
        if guess:
            note = f"known host: {guess}"
        elif name:
            note = f"reverse DNS: {name}"
        elif port == "443":
            note = "HTTPS endpoint (TLS; body not visible here)"
        else:
            note = "plain HTTP endpoint"
        shown = name or host
        lines.append(f"pid {pid:>7}  {proc:<16} {host}:{port} ({state:<13})  -> {shown}  [{note}]")
    print("\n".join(lines))
    print("\nHonest limit: this is a socket inventory, not a TLS MITM.")
    print("It cannot show request bodies. For stdio MCP servers there is no HTTP to see at all.")
    return 0


def main(argv=None):
    p = argparse.ArgumentParser(
        prog="net.py",
        description="Live view of what agent/MCP processes are talking to. "
                    "Stdlib + lsof/nettop; not a TLS MITM.",
    )
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("snapshot", help="table of TCP sockets of agent/MCP processes")

    q = sub.add_parser("whois-port", help="which pid/process holds a port")
    q.add_argument("--port", type=int, required=True, help="port number")

    t = sub.add_parser("tail-log", help="tail a JSONL/ndjson log of URLs")
    t.add_argument("--path", required=True, help="path to the .jsonl/.ndjson file")
    t.add_argument("--lines", type=int, default=20, help="lines to show (default 20)")

    u = sub.add_parser("urls", help="unique http(s) URLs from recent ZCode rollout logs")
    u.add_argument("--since", default="60m", help="window: 30s, 5m, 2h, 1d (default 60m)")
    u.add_argument("--limit", type=int, default=50, help="max URLs to show (default 50)")
    u.add_argument("--dir", default=os.path.expanduser("~/.zcode/cli/rollout"),
                  help="rollout dir or single file (default ~/.zcode/cli/rollout)")

    sub.add_parser("explain", help="guess what each :443/:80 remote is (reverse DNS)")

    args = p.parse_args(argv)
    return {
        "snapshot": cmd_snapshot,
        "whois-port": cmd_whois_port,
        "tail-log": cmd_tail_log,
        "urls": cmd_urls,
        "explain": cmd_explain,
    }[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())
