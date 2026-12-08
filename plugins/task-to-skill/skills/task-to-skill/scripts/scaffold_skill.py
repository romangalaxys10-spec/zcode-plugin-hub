#!/usr/bin/env python3
"""scaffold_skill.py: create a new ZCode SKILL.md skeleton from task args.

Stdlib only. Creates <dir>/<name>/SKILL.md with valid frontmatter and the
Goal / Procedure / Gotchas / Parameters sections prefilled from --goal and
--params. Refuses to overwrite an existing SKILL.md without --force. Prints
the created file path on success.

Exit codes:
  0  created (or validated) a SKILL.md
  1  target exists and --force was not given, or invalid arguments
  2  could not create the target directory
"""

import argparse
import datetime
import re
import sys
from pathlib import Path


TEMPLATE = """---
name: {name}
description: "When to use: {goal_short} Use this skill when re-running the same work on a new repo, machine, or date. Triggers: '{trigger}'."
---

# {title}

## Goal

{goal}

## Procedure

> Fill in from the real session. Every command below must have actually run
> successfully in the session that produced this skill. No invented steps.

1. (capture the first step: what it runs, what it produces, how to confirm)
2. (second step)

## Gotchas

> What was tried and failed, in the order hit. One bullet per dead end.

- (failed attempt, then the fix that beat it. If none, write "None hit in this run.")

## Parameters

> What varies between runs. The next run changes these; the procedure does not.

| Parameter | What it is | Default used last run |
|-----------|------------|-----------------------|
{param_rows}
"""


def kebab_check(name: str) -> bool:
    return re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", name) is not None


def param_rows(params: list[str]) -> str:
    if not params:
        return "| (none recorded) | - | - |"
    rows = []
    for p in params:
        p = p.strip()
        if not p:
            continue
        rows.append(f"| `{p}` | (describe) | (value used) |")
    return "\n".join(rows) if rows else "| (none recorded) | - | - |"


def main() -> int:
    ap = argparse.ArgumentParser(
        prog="scaffold_skill.py",
        description="Create a new ZCode SKILL.md skeleton from task capture args.",
    )
    ap.add_argument("--name", required=True,
                   help="kebab-case skill name, e.g. git-story")
    ap.add_argument("--goal", required=True,
                   help="one-line outcome the task delivered")
    ap.add_argument("--params", default="",
                   help="comma-separated varying parameters, e.g. 'repo, branch, date'")
    ap.add_argument("--dir", default="",
                   help="parent dir for the skill folder "
                        "(default: $HOME/.zcode/skills)")
    ap.add_argument("--trigger", default="",
                   help="a short trigger phrase for the description frontmatter")
    ap.add_argument("--force", action="store_true",
                   help="overwrite an existing SKILL.md (requires explicit user agreement)")
    args = ap.parse_args()

    if not kebab_check(args.name):
        print(f"error: --name must be kebab-case (lowercase letters, digits, single dashes): {args.name!r}",
              file=sys.stderr)
        return 1

    base = Path(args.dir).expanduser() if args.dir else Path.home() / ".zcode" / "skills"
    skill_dir = base / args.name
    target = skill_dir / "SKILL.md"

    if target.exists():
        if not args.force:
            print(f"error: {target} already exists. "
                  f"Re-run with --force only after the user explicitly agrees to replace it.",
                  file=sys.stderr)
            return 1

    try:
        skill_dir.mkdir(parents=True, exist_ok=True)
    except OSError as e:
        print(f"error: cannot create {skill_dir}: {e}", file=sys.stderr)
        return 2

    title = args.name.replace("-", " ").title()
    goal_short = args.goal if len(args.goal) <= 160 else args.goal[:157] + "..."
    params_list = [p for p in args.params.split(",")]
    body = TEMPLATE.format(
        name=args.name,
        title=title,
        goal_short=goal_short,
        trigger=args.trigger or f"run the {args.name} skill",
        goal=args.goal,
        param_rows=param_rows(params_list),
    )

    target.write_text(body, encoding="utf-8")
    try:
        target.chmod(0o644)
    except OSError:
        pass

    print(str(target))
    return 0


if __name__ == "__main__":
    sys.exit(main())
