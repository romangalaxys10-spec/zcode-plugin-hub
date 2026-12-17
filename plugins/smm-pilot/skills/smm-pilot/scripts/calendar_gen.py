#!/usr/bin/env python3
"""calendar_gen.py: 2-week content calendar skeleton with a gated publish path.

Two modes:

calendar (default)
  Build a two-week calendar from a themes list + cadence config, skipping
  themes that already appear in .smm/posted.jsonl. Prints a
  platform x date grid to stdout; optionally writes the calendar JSON.

  Usage:
    python3 calendar_gen.py --start 2026-10-29 --themes themes.json --config .smm/config.json --posted .smm/posted.jsonl --out .smm/out/2026-10-29/calendar.json

publish
  Run a configured platform publisher command against a draft file.
  Refuses to run without --approved-by-human, and only for platforms
  present under "publishers" in the config file.

  Usage:
    python3 calendar_gen.py --publish .smm/out/2026-10-29/x.md --platform x --config .smm/config.json --approved-by-human

Config file shape (.smm/config.json):
  {
    "themes": [{"name": "shipped-sqlite-wal", "kind": "feature"}, ...],
    "platforms": {"x": 3, "linkedin": 1, "reddit": 1, "newsletter": 1},
    "publishers": {"mastodon": {"bin": "toot", "args": ["-c"]}}
  }
platforms values are posts per week (int). themes may be omitted when
the same list is passed with --themes (a JSON file or a JSON string).

posted.jsonl lines: {"date": "...", "platform": "...", "theme": "..."}
A theme counts as used if any line's "theme" equals it (case-insensitive).

Exit codes:
  0  success (calendar written/printed; publisher command ran rc=0)
  1  publisher command failed, or usage-level refusal (e.g. no
     --approved-by-human, platform has no publisher, draft missing)
  2  bad input (invalid date, invalid JSON, unknown platform in cadence)
  3  publisher bin not found (reported, no crash)

Python 3 stdlib only. Cross-OS.
"""
import argparse
import json
import shlex
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path


def parse_date(s):
    try:
        return date.fromisoformat(s)
    except ValueError:
        print(f"error: invalid ISO date: {s!r} (expected YYYY-MM-DD)", file=sys.stderr)
        sys.exit(2)


def load_json_anywhere(path_str, what):
    p = Path(path_str)
    if p.is_file():
        raw = p.read_text(encoding="utf-8")
    else:
        raw = path_str
    try:
        return json.loads(raw)
    except json.JSONDecodeError as e:
        print(f"error: invalid JSON for {what}: {e}", file=sys.stderr)
        sys.exit(2)


def used_themes(posted_path):
    used = set()
    p = Path(posted_path)
    if not p.is_file():
        return used
    for i, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            print(f"WARNING: skipping malformed posted.jsonl line {i}", file=sys.stderr)
            continue
        t = rec.get("theme")
        if t:
            used.add(str(t).lower())
    return used


def build_calendar(args, config, themes):
    start = parse_date(args.start)
    cadence = config.get("platforms") or {}
    if not cadence:
        print("error: no platform cadence in config ('platforms' empty or missing)", file=sys.stderr)
        sys.exit(2)
    if not themes:
        print("error: no themes available (config 'themes' empty and no --themes given)", file=sys.stderr)
        sys.exit(2)

    used = used_themes(args.posted)
    fresh = [t for t in themes if str(t.get("name", "")).lower() not in used]
    skipped = [t.get("name") for t in themes if str(t.get("name", "")).lower() in used]
    if skipped:
        print(f"skipping {len(skipped)} already-posted theme(s): {', '.join(skipped)}", file=sys.stderr)

    total_days = 14
    weeks = [start + timedelta(days=7 * w) for w in range(2)]
    slots = []
    for w, week_start in enumerate(weeks):
        for platform, per_week in cadence.items():
            for i in range(per_week):
                day = week_start + timedelta(days=min(i, 6))
                # Round-robin themes across the two weeks; pad when themes run out.
                idx = (w * 4 + i) % max(len(fresh), 1)
                slots.append({
                    "date": day.isoformat(),
                    "platform": platform,
                    "theme": fresh[idx]["name"] if fresh else None,
                    "theme_kind": fresh[idx].get("kind") if fresh else None,
                })
    slots.sort(key=lambda s: (s["date"], s["platform"]))

    cal = {"start": start.isoformat(), "weeks": 2, "slots": slots, "skipped_themes": skipped}
    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(cal, indent=2) + "\n", encoding="utf-8")
        print(f"wrote {out} ({len(slots)} slots)", file=sys.stderr)

    # platform x date grid to stdout
    dates = [ (start + timedelta(days=d)).isoformat() for d in range(total_days) ]
    widths = {p: len(p) for p in cadence}
    header = "platform".ljust(max(widths.values(), default=8)) + "  " + "  ".join(dates[0::1])
    print(header)
    for platform in cadence:
        row = [None] * total_days
        for s in slots:
            if s["platform"] == platform:
                pos = dates.index(s["date"]) if s["date"] in dates else None
                if pos is not None:
                    row[pos] = s["theme"]
        print(platform.ljust(max(widths.values(), default=8)) + "  " + "  ".join((x or "-")[:12].ljust(14) for x in row))
    return cal


def publish(args, config):
    if not args.approved_by_human:
        print("refused: publishing requires --approved-by-human typed in this session", file=sys.stderr)
        print("fall back to the copy-paste path: the draft stays under .smm/out/", file=sys.stderr)
        sys.exit(1)
    publishers = config.get("publishers") or {}
    p = publishers.get(args.platform)
    if not p:
        print(f"refused: no publisher configured for platform {args.platform!r} in config 'publishers'", file=sys.stderr)
        print("fall back to the copy-paste path.", file=sys.stderr)
        sys.exit(1)
    draft = Path(args.publish_file)
    if not draft.is_file():
        print(f"error: draft file not found: {draft}", file=sys.stderr)
        sys.exit(1)
    body = draft.read_text(encoding="utf-8")
    cmdline = [str(p.get("bin", ""))] + [str(a) for a in (p.get("args") or [])]
    if not p.get("bin"):
        print("error: publisher has no 'bin' in config", file=sys.stderr)
        sys.exit(2)
    print(f"running: {' '.join(shlex.quote(c) for c in cmdline)}", file=sys.stderr)
    try:
        r = subprocess.run(cmdline, input=body, text=True, capture_output=True, timeout=args.timeout)
    except FileNotFoundError:
        print(f"error: publisher binary not found: {cmdline[0]}", file=sys.stderr)
        sys.exit(3)
    except subprocess.TimeoutExpired:
        print(f"error: publisher timed out after {args.timeout}s", file=sys.stderr)
        sys.exit(1)
    if r.stdout:
        print(r.stdout, end="")
    if r.stderr:
        print(r.stderr, end="", file=sys.stderr)
    if r.returncode != 0:
        print(f"publisher exited {r.returncode}; nothing was posted", file=sys.stderr)
        sys.exit(1)
    print(f"posted {args.platform}: {draft.name} (publisher rc=0)", file=sys.stderr)


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="calendar_gen.py",
        description="Two-week content calendar skeleton; gated publish path for configured platform CLIs.",
    )
    parser.add_argument("--start", default=date.today().isoformat(), help="calendar start, ISO date (default today)")
    parser.add_argument("--themes", help="JSON file path or inline JSON: list of {name, kind}")
    parser.add_argument("--config", default=".smm/config.json", help="cadence + publishers config JSON")
    parser.add_argument("--posted", default=".smm/posted.jsonl", help="ledger of already-posted themes")
    parser.add_argument("--out", help="write the calendar JSON to this path")
    parser.add_argument("--publish", dest="publish_file", help="draft file to publish (publish mode)")
    parser.add_argument("--platform", help="platform name for publish mode")
    parser.add_argument("--approved-by-human", action="store_true", dest="approved_by_human",
                        help="required to run a publisher; the user must type this phrase in-session first")
    parser.add_argument("--timeout", type=int, default=120, help="publisher timeout seconds (default 120)")
    args = parser.parse_args(argv)

    config = load_json_anywhere(args.config, "config")
    if args.publish_file:
        if not args.platform:
            print("error: --publish requires --platform", file=sys.stderr)
            sys.exit(1)
        publish(args, config)
        return
    themes = config.get("themes") or []
    if args.themes:
        themes = load_json_anywhere(args.themes, "themes")
    if not isinstance(themes, list):
        print("error: themes must be a JSON list of {name, kind}", file=sys.stderr)
        sys.exit(2)
    for t in themes:
        if not isinstance(t, dict) or "name" not in t:
            print(f"error: theme entry missing 'name': {t!r}", file=sys.stderr)
            sys.exit(2)
    build_calendar(args, config, themes)


if __name__ == "__main__":
    main()
