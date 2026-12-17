#!/usr/bin/env python3
"""AntiGem Jarvis voice on macOS: `say`, no microphone, no wake word."""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

FLAG = Path.home() / ".zcode" / "jarvis-voice" / "off"


def say(text: str, rate: int, voice: str | None) -> int:
    if FLAG.exists():
        print(json.dumps({"ok": False, "reason": "voice off", "text": text}))
        return 0
    if not text.strip():
        print(json.dumps({"ok": False, "reason": "empty"}))
        return 2
    cmd = ["say", "-r", str(rate)]
    if voice:
        cmd += ["-v", voice]
    cmd.append(text)
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr.strip(), file=sys.stderr)
        return 3
    print(json.dumps({"ok": True, "spoken": text}))
    return 0


def tasks_line() -> str:
    script = Path.home() / ".zcode" / "workspace" / "default" / "plugins" / "jarvis-tasks" / "skills" / "jarvis-tasks" / "scripts" / "jarvis_tasks.py"
    if not script.exists():
        return "Jarvis tasks plugin is not installed."
    r = subprocess.run(["python3", str(script), "list"], capture_output=True, text=True)
    try:
        data = json.loads(r.stdout)
    except json.JSONDecodeError:
        return "Could not read jarvis-tasks."
    n = data.get("active", 0)
    tasks = data.get("tasks", [])
    if n == 0:
        return "No active Jarvis tasks."
    names = "; ".join(t.get("title", t.get("id", "?")) for t in tasks[:3])
    more = f" and {n - 3} more" if n > 3 else ""
    return f"{n} active task{'' if n == 1 else 's'}: {names}{more}."


def main() -> None:
    p = argparse.ArgumentParser(prog="jarvis-voice", description="Speak Jarvis lines with macOS say")
    p.add_argument("--rate", type=int, default=175)
    p.add_argument("--voice", default=None, help="say voice, e.g. Samantha")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("speak")
    s.add_argument("text")

    sub.add_parser("tasks")
    sub.add_parser("on")
    sub.add_parser("off")
    sub.add_parser("status")

    a = p.parse_args()
    if a.cmd == "speak":
        sys.exit(say(a.text, a.rate, a.voice))
    if a.cmd == "tasks":
        sys.exit(say(tasks_line(), a.rate, a.voice))
    if a.cmd == "off":
        FLAG.parent.mkdir(parents=True, exist_ok=True)
        FLAG.write_text("off")
        print(json.dumps({"ok": True, "voice": "off"}))
        return
    if a.cmd == "on":
        FLAG.unlink(missing_ok=True)
        print(json.dumps({"ok": True, "voice": "on"}))
        return
    if a.cmd == "status":
        print(json.dumps({"ok": True, "voice": "off" if FLAG.exists() else "on"}))
        return


if __name__ == "__main__":
    main()
