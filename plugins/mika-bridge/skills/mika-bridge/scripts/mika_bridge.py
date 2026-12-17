#!/usr/bin/env python3
"""mika_bridge: stdlib wrapper around the documented `mika` CLI.

Mika (github.com/wangzan101/mika, Apache-2.0) is an on-device AI agent for
Android. This script does not implement any phone protocol: it only locates
and invokes the `mika` CLI (or the Skill's bundled mika_cli.py) and reports
what the CLI returns.

Subcommands:
  status            environment check (no task id) or task state (with --task)
  connect           run `mika connect` for the target phone
  send TEXT...      submit a task (`mika task run --goal-file`)
  list              recent tasks (`mika task list`)
  answer TID TEXT   answer an open question on a task
  result TID        poll to a terminal state, then print the task object
  cancel TID        cancel a task

Global options:
  --cli PATH        mika executable, or path to mika_cli.py (Python 3.10+ needed)
  --adb-serial S    pass-through `--device S` to the CLI (USB/ADB target)
  --url U           pass-through `--url` for Wi-Fi / private VPN links
  --token-file F    pass-through `--token-file` for Wi-Fi / private VPN links
  --human           human-readable output instead of JSON (default is JSON)
  --task TID        with `status`, fetch task state instead of environment

Exit codes: 0 ok; 2 mika CLI missing (install help printed); otherwise the
CLI's own exit code (0 ok, 1 rejected/failed, 2 config/connection, 4 write
outcome unknown, 130 local interrupt). See Mika docs/cli.en.md.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

INSTALL_HELP = """\
The `mika` CLI was not found on PATH. Install it, per Mika's documented
path (docs/computer-install.en.md):

  1. Prerequisites: Python 3.10+, Git, pipx. For adb connections also
     Android platform-tools (adb).
  2. Resolve the latest release tag, e.g.:
       curl -s https://api.github.com/repos/wangzan101/Mika/releases/latest
     (tag_name like "v0.1.31" -> use that tag as <tag>)
  3. Install:
       pipx install 'git+https://github.com/wangzan101/Mika.git@<tag>#subdirectory=tools/mika'
     Verify:  mika --version

Alternative (Skill-only, no separate CLI install):
  Copy the `tools/mika` folder from the release into your agent's skills
  directory, then pass its script explicitly:
       --cli /path/to/<skills-directory>/mika/scripts/mika_cli.py
"""

TERMINAL_STATES = {
    "completed", "complete", "done", "failed", "failure",
    "cancelled", "canceled", "error", "timeout", "terminal",
}


def fail(code, message, **extra):
    payload = {"ok": False, "error": message}
    payload.update(extra)
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    sys.exit(code)


def find_cli(cli_arg):
    """Return an argv prefix for invoking mika, or None if not found."""
    if cli_arg:
        if cli_arg.endswith(".py"):
            return [sys.executable, cli_arg]
        if not os.path.isfile(cli_arg):
            fail(2, "--cli path does not exist: %s" % cli_arg)
        return [cli_arg]
    found = shutil.which("mika")
    if found:
        return [found]
    print(INSTALL_HELP, file=sys.stderr)
    print(json.dumps({"ok": False, "error": "mika CLI not found on PATH",
                      "install_help": True}))
    sys.exit(2)


def run_cli(prefix, args, timeout):
    """Run the CLI; return (exit_code, stdout, stderr, parsed_or_text)."""
    cmd = list(prefix) + args
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    parsed = proc.stdout
    stripped = proc.stdout.strip()
    if stripped:
        try:
            parsed = json.loads(stripped)
        except (json.JSONDecodeError, ValueError):
            parsed = proc.stdout
    return proc.returncode, proc.stdout, proc.stderr, parsed


class Human(object):
    def __init__(self, enabled):
        self.enabled = enabled

    def emit(self, action, rc, out, err, parsed=None, note=None):
        payload = {"action": action, "ok": rc == 0, "cli_exit": rc}
        if parsed is not None:
            payload["result"] = parsed
        if out and parsed is None:
            payload["result"] = out.strip()
        if err:
            payload["stderr"] = err.strip()
        if note:
            payload["note"] = note
        if self.enabled:
            lines = ["[%s] cli exit %d" % (action, rc)]
            text = json.dumps(parsed if parsed is not None else out,
                              ensure_ascii=False, indent=2)
            lines.append(text)
            if err:
                lines.append("stderr: " + err.strip())
            if note:
                lines.append("note: " + note)
            print("\n".join(lines))
        else:
            print(json.dumps(payload, ensure_ascii=False, indent=2))


def base_args(ctx, with_device=True):
    a = []
    if with_device and ctx.adb_serial:
        a += ["--device", ctx.adb_serial]
    if ctx.url:
        a += ["--url", ctx.url]
    if ctx.token_file:
        a += ["--token-file", ctx.token_file]
    return a


def device_args(ctx):
    return ["--device", ctx.adb_serial] if ctx.adb_serial else []


def with_json(args):
    if "--json" not in args:
        args = list(args) + ["--json"]
    return args


def temp_file_for(text, prefix):
    fd, path = tempfile.mkstemp(prefix=prefix, suffix=".txt", text=True)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(text)
    return path


def check_environment(ctx, human, task_id=None, wait=False):
    prefix = find_cli(ctx.cli)
    if task_id:
        args = with_json(base_args(ctx) + ["task"]
                        + (["wait", task_id, "--timeout", "45"]
                           if wait else ["status", task_id]))
    else:
        args = ["--version"]
    rc, out, err, parsed = run_cli(prefix, args, timeout=90)
    note = None
    if task_id is None:
        try:
            ver = json.dumps(parsed) if isinstance(parsed, (dict, list)) else out.strip()
            note = "mika at %s; version: %s" % (" ".join(prefix), ver)
        except Exception:
            note = "mika at %s" % " ".join(prefix)
    human.emit("status", rc, out, err, parsed=parsed, note=note)
    if rc != 0:
        sys.exit(rc)


def connect(ctx, human):
    prefix = find_cli(ctx.cli)
    args = with_json(base_args(ctx) + ["connect"])
    rc, out, err, parsed = run_cli(prefix, args, timeout=90)
    note = ("connect only proves API reachability and readable device state; "
            "it does not prove a task will complete")
    human.emit("connect", rc, out, err, parsed=parsed, note=note)
    if rc != 0:
        sys.exit(rc)


def send(ctx, human, text):
    prefix = find_cli(ctx.cli)
    goal_path = temp_file_for(text, "mika_goal_")
    try:
        args = with_json(base_args(ctx) + ["task", "run",
                                           "--goal-file", goal_path])
        rc, out, err, parsed = run_cli(prefix, args, timeout=90)
        human.emit("send", rc, out, err, parsed=parsed,
                   note="task id is in the returned JSON; use it with "
                        "status/result/answer/cancel")
        if rc != 0:
            sys.exit(rc)
    finally:
        try:
            os.unlink(goal_path)
        except OSError:
            pass


def list_tasks(ctx, human, limit):
    prefix = find_cli(ctx.cli)
    args = with_json(base_args(ctx) + ["task", "list",
                                       "--limit", str(limit)])
    rc, out, err, parsed = run_cli(prefix, args, timeout=90)
    human.emit("list", rc, out, err, parsed=parsed)
    if rc != 0:
        sys.exit(rc)


def answer(ctx, human, task_id, text):
    prefix = find_cli(ctx.cli)
    answer_path = temp_file_for(text, "mika_answer_")
    try:
        args = with_json(base_args(ctx) + ["task", "answer", task_id,
                                           "--text-file", answer_path])
        rc, out, err, parsed = run_cli(prefix, args, timeout=90)
        note = ("answer only works on a question that is currently open; "
                "an `accepted` ack does not end the task")
        human.emit("answer", rc, out, err, parsed=parsed, note=note)
        if rc != 0:
            sys.exit(rc)
    finally:
        try:
            os.unlink(answer_path)
        except OSError:
            pass


def state_of(parsed):
    if isinstance(parsed, dict):
        for key in ("state", "status", "task_status", "lifecycle"):
            val = parsed.get(key)
            if isinstance(val, str):
                return val
            if isinstance(val, dict) and isinstance(val.get("state"), str):
                return val["state"]
    return None


def result(ctx, human, task_id, timeout):
    prefix = find_cli(ctx.cli)
    deadline = time.time() + max(0, timeout)
    last = None
    while True:
        wait_args = with_json(base_args(ctx) +
                              ["task", "wait", task_id, "--timeout", "45"])
        rc, out, err, parsed = run_cli(prefix, wait_args, timeout=95)
        if rc in (1, 4, 2):
            human.emit("result", rc, out, err, parsed=parsed,
                       note="poll stopped at cli exit %d" % rc)
            sys.exit(rc)
        state = state_of(parsed)
        if state and state.strip().lower() in TERMINAL_STATES:
            last = parsed
            break
        last = parsed
        if time.time() >= deadline:
            human.emit("result", 0, "", "", parsed=last,
                       note="timeout reached; task may still be running")
            sys.exit(0)
        time.sleep(1)
    state = state_of(last)
    note = "task reached terminal state: %s" % state if state else "terminal"
    human.emit("result", 0, "", "", parsed=last, note=note)


def cancel(ctx, human, task_id):
    prefix = find_cli(ctx.cli)
    args = with_json(base_args(ctx) + ["task", "cancel", task_id])
    rc, out, err, parsed = run_cli(prefix, args, timeout=90)
    note = ("`accepted` is an acknowledgement only: poll the task and observe "
            "cancelled before reporting it has stopped; use `result` to verify")
    human.emit("cancel", rc, out, err, parsed=parsed, note=note)
    if rc != 0:
        sys.exit(rc)


def _add_global_flags(p):
    """Register the global pass-through flags on a parser.

    Added to the top-level parser and to every subparser so the flags work
    both before and after the subcommand. Subparser parsing reuses the same
    namespace, so a flag given before the subcommand survives.
    """
    p.add_argument("--cli", default=None,
                  help="path to mika executable or mika_cli.py (default: "
                       "`mika` on PATH)")
    p.add_argument("--adb-serial", default=None,
                   help="pass-through `--device SERIAL` for the target phone")
    p.add_argument("--url", default=None,
                  help="pass-through `--url` (Wi-Fi / private VPN link)")
    p.add_argument("--token-file", default=None,
                  help="pass-through `--token-file` (Wi-Fi / private VPN)")
    p.add_argument("--human", action="store_true",
                   help="human-readable output instead of JSON")


def main(argv=None):
    p = argparse.ArgumentParser(
        prog="mika_bridge.py",
        description="Stdlib wrapper around the documented `mika` CLI "
                    "(Mika, github.com/wangzan101/mika, Apache-2.0). "
                    "Drives the on-phone agent: connect, send, poll, "
                    "answer, result, cancel.")
    _add_global_flags(p)
    sub = p.add_subparsers(dest="cmd", required=True)

    def _mk(name, help_text):
        q = sub.add_parser(name, help=help_text)
        _add_global_flags(q)
        return q

    s = _mk("status", "environment check, or task state "
                     "with --task / --wait")
    s.add_argument("--task", default=None, help="task id to inspect")
    s.add_argument("--wait", action="store_true",
                   help="block up to the CLI's 50s wait budget")

    c = _mk("connect", "connect to the phone (mika connect)")

    sd = _mk("send", "submit a task")
    sd.add_argument("text", nargs="+", help="task goal text (joined)")

    ls = _mk("list", "list recent tasks")
    ls.add_argument("--limit", type=int, default=10)

    an = _mk("answer", "answer an open question on a task")
    an.add_argument("task_id")
    an.add_argument("text", nargs="+")

    rs = _mk("result", "poll a task to a terminal state")
    rs.add_argument("task_id")
    rs.add_argument("--timeout", type=int, default=300,
                    help="max seconds to keep polling (default 300)")

    ca = _mk("cancel", "cancel a task")
    ca.add_argument("task_id")

    # Two-pass parse: global flags are registered on the top-level parser AND
    # on each subparser so they may appear before or after the subcommand.
    # Subparser defaults clobber earlier values, so merge: a flag given
    # before the subcommand wins when the main pass left it None.
    g = argparse.ArgumentParser(add_help=False)
    _add_global_flags(g)
    pre, _ = g.parse_known_args(argv)
    ctx = p.parse_args(argv)
    for attr in ("cli", "adb_serial", "url", "token_file"):
        if getattr(ctx, attr, None) is None:
            setattr(ctx, attr, getattr(pre, attr, None))
    if getattr(ctx, "human", False) is False and getattr(pre, "human", False):
        ctx.human = True
    human = Human(ctx.human)

    if ctx.cmd == "status":
        check_environment(ctx, human, task_id=ctx.task, wait=ctx.wait)
    elif ctx.cmd == "connect":
        connect(ctx, human)
    elif ctx.cmd == "send":
        send(ctx, human, " ".join(ctx.text))
    elif ctx.cmd == "list":
        list_tasks(ctx, human, ctx.limit)
    elif ctx.cmd == "answer":
        answer(ctx, human, ctx.task_id, " ".join(ctx.text))
    elif ctx.cmd == "result":
        result(ctx, human, ctx.task_id, ctx.timeout)
    elif ctx.cmd == "cancel":
        cancel(ctx, human, ctx.task_id)


if __name__ == "__main__":
    main()
