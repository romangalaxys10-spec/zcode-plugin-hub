#!/usr/bin/env python3
"""Add a Swarmstorm section to the installed fable cache skill (zn-safe)."""
from __future__ import annotations

import pathlib
import sys

MARK = "### Swarmstorm (parallelize / delegate)"
BLOCK = """### Swarmstorm (parallelize / delegate)

When the work splits into independent parts, or the user says swarm / delegate / parallelize:

1. Generative UI form (orchestra_form -> AskUserQuestion) if not already shown.
2. Swarmstorm `orchestrate` Propose the run -> `Go, or adjust?` -> dispatch.
3. Fable research seeds the planner/orchestrator brief. Verifiers still walk the running result.
4. Fast mode does not open a swarm.

"""

def main() -> int:
    home = pathlib.Path.home()
    base = home / ".zcode/cli/plugins/cache/dev-market-researches-e1947603/fable"
    skill = None
    if base.exists():
        versions = sorted((p for p in base.iterdir() if p.is_dir()), key=lambda p: p.name)
        for v in reversed(versions):
            cand = v / "skills/fable/SKILL.md"
            if cand.exists():
                skill = cand
                break
    if not skill:
        print("no installed fable SKILL.md")
        return 1
    text = skill.read_text()
    if MARK in text:
        print(f"already patched: {skill}")
        return 0
    needle = "Fable research seeds the planner prompt; it does not replace the coder or the reviewer. Never invent a planner/coder/reviewer reply.\n"
    if needle not in text:
        print(f"insert point missing in {skill}")
        return 1
    text = text.replace(needle, needle + "\n" + BLOCK, 1)
    backup = skill.with_suffix(".md.bak-swarmstorm")
    backup.write_text(skill.read_text())
    skill.write_text(text)
    print(f"patched {skill}")
    print(f"backup {backup}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
