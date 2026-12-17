#!/usr/bin/env python3
"""agent-relay: detect and one-shot-ask the AntiGem coding agents.

Agents: claude, codex, opencode, agy.
Locator mirrors AntiGem AgentLocator.swift:
env var, well-known home paths, then PATH.

Exit codes: 0 success, 2 missing binary, 3 non-zero child exit (or timeout).
Python 3 stdlib only.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

VERSION_TIMEOUT_S = 8
ASK_TIMEOUT_S = 120

HOME = Path(os.environ.get("HOME", str(Path.home())))

# Candidate paths mirror AgentLocator.swift exactly: env first,
# then well-known locations, then PATH (via locate()).
ENV_VAR = {
    "claude": "CLAUDE_BIN",
    "codex": "CODEX_BIN",
    "opencode": "OPENCODE_BIN",
    "agy": "AGY_BIN",
}

KNOWN = {
    "claude": [
        "/usr/local/bin/claude",
        "/usr/bin/claude",
        str(HOME / ".local" / "bin" / "claude"),
        str(HOME / ".claude" / "local" / "claude"),
        str(HOME / ".npm-global" / "bin" / "claude"),
    ],
    "codex": [
        "/usr/local/bin/codex",
        "/usr/bin/codex",
        str(HOME / ".local" / "bin" / "codex"),
        str(HOME / ".local" / "bin" / "codex-fast"),
        str(HOME / ".codex" / "bin" / "codex"),
    ],
    "opencode": [
        "/usr/local/bin/opencode",
        "/usr/bin/opencode",
        str(HOME / ".opencode" / "bin" / "opencode"),
        str(HOME / ".local" / "bin" / "opencode"),
    ],
    "agy": [
        "/usr/local/bin/agy",
        "/usr/bin/agy",
        str(HOME / ".local" / "bin" / "agy"),
        str(HOME / ".antigravity" / "bin" / "agy"),
    ],
}


def is_executable(path):
    return bool(path) and os.path.isfile(path) and os.access(path, os.X_OK)


def locate(agent, path_env=None):
    """Find the binary for agent: env override, known paths, then PATH."""
    env = os.environ.get(ENV_VAR[agent], "")
    for cand in [env] + KNOWN[agent]:
        if is_executable(cand):
            return cand
    if path_env is None:
        path_env = os.environ.get("PATH", "")
    for directory in path_env.split(os.pathsep):
        if not directory:
            continue
        candidate = os.path.join(directory, agent)
        if is_executable(candidate):
            return candidate
    return None


def binary_version(bin_path):
    """Run `<bin> --version` with an 8s timeout. Returns first line, or None."""
    try:
        proc = subprocess.run(
            [bin_path, "--version"],
            capture_output=True,
            text=True,
            timeout=VERSION_TIMEOUT_S,
        )
        out = (proc.stdout or proc.stderr).strip().splitlines()
        return out[0].strip() if out else None
    except subprocess.TimeoutExpired:
        print(
            "warning: %s --version timed out after %ds" % (bin_path, VERSION_TIMEOUT_S),
            file=sys.stderr,
        )
        return None
    except OSError as exc:
        print("warning: %s --version failed: %s" % (bin_path, exc), file=sys.stderr)
        return None


def cmd_detect(_args):
    results = []
    for agent in ("claude", "codex", "opencode", "agy"):
        path = locate(agent)
        results.append(
            {"agent": agent, "path": path, "version_or_null": binary_version(path) if path else None}
        )
    print(json.dumps(results, indent=2))
    return 0


def find_codex_fallback():
    """codex-fast as a fallback when plain codex is the detected binary."""
    fast_home = str(HOME / ".local" / "bin" / "codex-fast")
    if is_executable(fast_home):
        return fast_home
    return shutil.which("codex-fast")


def run_child(cmd, cwd, timeout):
    """Run cmd. Returns (code, stdout, stderr, timed_out)."""
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            cwd=cwd or None,
            timeout=timeout,
        )
        return proc.returncode, proc.stdout, proc.stderr, False
    except subprocess.TimeoutExpired as exc:
        out = exc.output.decode() if isinstance(exc.output, bytes) else (exc.output or "")
        err = exc.stderr.decode() if isinstance(exc.stderr, bytes) else (exc.stderr or "")
        return -1, out, err, True
    except OSError as exc:
        print("error: could not run %s: %s" % (cmd[0], exc), file=sys.stderr)
        return -2, "", str(exc), False


def extract_claude_result(raw_stdout):
    """Parse `claude -p --output-format json` stdout; fall back to raw text."""
    text = (raw_stdout or "").strip()
    if not text:
        return ""
    try:
        obj = json.loads(text)
    except (json.JSONDecodeError, ValueError):
        return text
    if isinstance(obj, dict):
        for key in ("result", "text", "content", "message"):
            value = obj.get(key)
            if isinstance(value, str) and value:
                return value
    return text


def cmd_ask(args):
    prompt = args.prompt
    agent = args.agent

    if agent == "claude":
        bin_path = locate("claude")
        if not bin_path:
            print("error: claude binary not found. Set CLAUDE_BIN or install it.", file=sys.stderr)
            return 2
        cmd = [bin_path, "-p", prompt, "--output-format", "json"]
        if args.model:
            cmd += ["--model", args.model]
        code, out, err, timed_out = run_child(cmd, args.cwd, args.timeout)
        if timed_out:
            print("error: claude timed out after %ds" % args.timeout, file=sys.stderr)
            return 3
        if code != 0:
            if err.strip():
                print("error (claude exit %d): %s" % (code, err.strip()), file=sys.stderr)
            return 3
        print(extract_claude_result(out))
        return 0

    if agent == "codex":
        first = locate("codex")
        candidates = [first] if first else []
        if not first:
            print("error: codex binary not found. Set CODEX_BIN or install it.", file=sys.stderr)
            return 2
        # Try codex, then codex-fast, per the relay contract.
        fallback = find_codex_fallback()
        if fallback and os.path.realpath(fallback) != os.path.realpath(first):
            candidates.append(fallback)
        last_err = ""
        for index, bin_path in enumerate(candidates):
            cmd = [bin_path, "exec", prompt]
            code, out, err, timed_out = run_child(cmd, args.cwd, args.timeout)
            if out.strip():
                print(out, end="" if out.endswith("\n") else "\n")
            if code == 0:
                return 0
            last_err = err.strip() or ("timed out after %ds" % args.timeout if timed_out else "exit %d" % code)
        print("error: %s: %s" % ("codex", last_err), file=sys.stderr)
        return 3

    if agent == "opencode":
        bin_path = locate("opencode")
        if not bin_path:
            print("error: opencode binary not found. Set OPENCODE_BIN or install it.", file=sys.stderr)
            return 2
        cmd = [bin_path, "run", prompt]
        code, out, err, timed_out = run_child(cmd, args.cwd, args.timeout)
        if out.strip():
            print(out, end="" if out.endswith("\n") else "\n")
        if code == 0:
            return 0
        if timed_out:
            print("error: opencode timed out after %ds" % args.timeout, file=sys.stderr)
        elif err.strip():
            print("error (opencode exit %d): %s" % (code, err.strip()), file=sys.stderr)
        return 3

    print("antigravity chat is not supported (hub gRPC). Use detect.", file=sys.stderr)
    return 2


def cmd_run(args):
    bin_path = locate(args.agent)
    if not bin_path:
        print(
            "error: %s binary not found. Set %s or install it." % (args.agent, ENV_VAR.get(args.agent, "")),
            file=sys.stderr,
        )
        return 2
    cmd = [bin_path] + list(args.args)
    code, out, err, timed_out = run_child(cmd, None, None)
    if out:
        sys.stdout.write(out)
        sys.stdout.flush()
    if err:
        sys.stderr.write(err)
        sys.stderr.flush()
    if code == 0:
        return 0
    if timed_out:
        print("error: timed out", file=sys.stderr)
    print("error: %s exited with %d" % (args.agent, code), file=sys.stderr)
    return 3


def build_parser():
    parser = argparse.ArgumentParser(
        prog="relay.py",
        description="Detect and one-shot-ask the AntiGem coding agents (claude, codex, opencode, agy).",
    )
    sub = parser.add_subparsers(dest="command")

    p_detect = sub.add_parser("detect", help="print a JSON array of {agent, path, version_or_null}")
    p_detect.set_defaults(func=cmd_detect)

    p_ask = sub.add_parser("ask", help="one-shot prompt to claude, codex, or opencode")
    p_ask.add_argument("--agent", required=True, help="claude | codex | opencode (agy: detect only)")
    p_ask.add_argument("--prompt", required=True)
    p_ask.add_argument("--cwd", default=None, help="working directory for the child process")
    p_ask.add_argument("--timeout", type=int, default=ASK_TIMEOUT_S, help="seconds, default 120")
    p_ask.add_argument("--model", default=None, help="model flag (claude only)")
    p_ask.set_defaults(func=cmd_ask)

    p_run = sub.add_parser("run", help="passthrough: run --agent NAME -- ARGS...")
    p_run.add_argument("--agent", required=True, choices=["claude", "codex", "opencode", "agy"])
    p_run.add_argument("args", nargs=argparse.REMAINDER, help="args after a bare -- separator")
    p_run.set_defaults(func=cmd_run)

    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    if not hasattr(args, "func"):
        parser.print_help()
        return 0
    if args.command == "run":
        # argparse.REMAINDER keeps a leading bare "--"; strip it so it is not
        # passed to the child as its own flag.
        if args.args and args.args[0] == "--":
            args.args = args.args[1:]
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
