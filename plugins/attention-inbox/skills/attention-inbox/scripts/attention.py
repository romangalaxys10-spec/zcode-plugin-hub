#!/usr/bin/env python3
"""Human attention inbox: a work queue of what needs a person.

live-desk is read-only watching; this is the queue a human must act
on (approvals, questions, stalled/failed runs, review asks).

Store: one JSON line per item.
  ~/.zcode/attention/inbox.jsonl     pending items
  ~/.zcode/attention/resolved.jsonl  resolved items (decision + note)

States: pending -> resolved. Pending is capped at 100; overflow drops
the oldest RESOLVED entries first, never pending items.

Python 3 stdlib only.
"""
from __future__ import annotations

import argparse
import json
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

KINDS = ("approval", "question", "stalled", "failed", "review")
DECISIONS = ("allow", "deny", "answer")
SOURCES = ("jarvis-tasks", "repo-superagent", "manual")
MAX_PENDING = 100


def store_dir() -> Path:
    p = Path.home() / ".zcode" / "attention"
    p.mkdir(parents=True, exist_ok=True)
    return p


def inbox_path() -> Path:
    return store_dir() / "inbox.jsonl"


def resolved_path() -> Path:
    return store_dir() / "resolved.jsonl"


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def read_lines(path: Path) -> list[dict]:
    if not path.exists():
        return []
    out = []
    for raw in path.read_text().splitlines():
        raw = raw.strip()
        if not raw:
            continue
        try:
            item = json.loads(raw)
            if isinstance(item, dict):
                out.append(item)
        except json.JSONDecodeError:
            continue
    return out


def append_line(path: Path, obj: dict) -> None:
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False) + "\n")


def find_item(item_id: str) -> tuple[dict, Path] | tuple[None, None]:
    """Return (item, path) for PENDING items, or (None, None).

    Already-resolved items are found separately by cmd_show, which
    reports their final state.
    """
    for item in read_lines(inbox_path()):
        if item.get("id") == item_id:
            return item, inbox_path()
    return None, None


def find_resolved(item_id: str) -> dict | None:
    for item in read_lines(resolved_path()):
        if item.get("id") == item_id:
            return item
    return None


def trim_store() -> None:
    """Cap the store at MAX_PENDING total lines, dropping oldest RESOLVED first.

    Pending items are never dropped. If the inbox file itself somehow
    exceeds the cap (e.g. hand-edited), keep the newest pending lines.
    """
    pend = read_lines(inbox_path())
    res = read_lines(resolved_path())
    if len(pend) > MAX_PENDING:
        pend = pend[-MAX_PENDING:]
        with inbox_path().open("w", encoding="utf-8") as f:
            for item in pend:
                f.write(json.dumps(item, ensure_ascii=False) + "\n")
    room = MAX_PENDING - len(pend)
    if len(res) > room:
        res = res[-room:] if room > 0 else []
        if res:
            with resolved_path().open("w", encoding="utf-8") as f:
                for item in res:
                    f.write(json.dumps(item, ensure_ascii=False) + "\n")
        elif room <= 0:
            resolved_path().unlink(missing_ok=True)


def emit(obj: dict, code: int = 0) -> None:
    print(json.dumps(obj, ensure_ascii=False))
    if code:
        sys.exit(code)


def cmd_add(a: argparse.Namespace) -> None:
    if a.kind not in KINDS:
        emit({"ok": False, "error": f"kind must be one of {', '.join(KINDS)}"}, 2)
    if a.source not in SOURCES:
        emit({"ok": False, "error": f"source must be one of {', '.join(SOURCES)}"}, 2)
    item = {
        "id": uuid.uuid4().hex[:8],
        "kind": a.kind,
        "title": a.title,
        "detail": a.detail or "",
        "source": a.source,
        "ref": a.ref or "",
        "state": "pending",
        "created": now(),
    }
    append_line(inbox_path(), item)
    trim_store()
    _fanout_telegram(item)
    emit({"ok": True, "id": item["id"], "kind": a.kind, "title": a.title,
          "pending": len(read_lines(inbox_path()))})


def _fanout_telegram(item: dict) -> None:
    """Best-effort Telegram ping via phone-bridge. Never raise. Skip if no config."""
    import subprocess
    here = Path(__file__).resolve()
    # scripts -> skill -> skills -> plugin -> plugins
    tg = here.parents[4] / "phone-bridge" / "skills" / "phone-bridge" / "scripts" / "tg_notify.py"
    cfg = Path.home() / ".config" / "zcode-phone-bridge" / "config.json"
    if not (tg.exists() and cfg.exists()):
        return
    text = f"Needs you ({item.get('kind')}): {item.get('title', '')}"
    if item.get("detail"):
        text += f" — {str(item['detail'])[:160]}"
    try:
        subprocess.Popen(
            ["python3", str(tg), "--status", "info", "--text", text],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
    except Exception:
        pass


def cmd_list(a: argparse.Namespace) -> None:
    items = read_lines(inbox_path())
    if not a.all:
        items = [i for i in items if i.get("state") == "pending"]
    for i in items:
        emit(i)
    if a.all:
        for i in read_lines(resolved_path())[-20:]:
            emit(i)
    emit({"ok": True, "count": len(items), "scope": "all" if a.all else "pending"})


def cmd_resolve(a: argparse.Namespace) -> None:
    if a.decision not in DECISIONS:
        emit({"ok": False, "error": f"decision must be one of {', '.join(DECISIONS)}"}, 2)
    item, _where = find_item(a.id)
    if item is None:
        if find_resolved(a.id) is not None:
            emit({"ok": False, "error": f"item {a.id!r} is already resolved"}, 1)
        emit({"ok": False, "error": f"no item with id {a.id!r}"}, 4)
    # remove from inbox
    pend = read_lines(inbox_path())
    kept = [i for i in pend if i.get("id") != a.id]
    with inbox_path().open("w", encoding="utf-8") as f:
        for i in kept:
            f.write(json.dumps(i, ensure_ascii=False) + "\n")
    resolved = dict(item)
    resolved["state"] = "resolved"
    resolved["decision"] = a.decision
    resolved["note"] = a.note or ""
    resolved["resolved_at"] = now()
    append_line(resolved_path(), resolved)
    trim_store()
    emit(resolved)


def cmd_pending_count(a: argparse.Namespace) -> None:
    n = len(read_lines(inbox_path()))
    emit({"ok": True, "pending": n, "cap": MAX_PENDING})


def cmd_show(a: argparse.Namespace) -> None:
    item, _where = find_item(a.id)
    if item is None:
        item = find_resolved(a.id)
    if item is None:
        emit({"ok": False, "error": f"no item with id {a.id!r}"}, 4)
    emit(item)


def main() -> None:
    p = argparse.ArgumentParser(
        prog="attention.py",
        description="Human attention inbox: the work queue of what needs a person.",
    )
    sub = p.add_subparsers(dest="cmd", required=True)

    sp = sub.add_parser("add", help="queue something for a human")
    sp.add_argument("--kind", required=True, choices=KINDS)
    sp.add_argument("--title", required=True)
    sp.add_argument("--detail", default="")
    sp.add_argument("--source", default="manual", choices=SOURCES)
    sp.add_argument("--ref", default="", help="external id, e.g. a jarvis task id")
    sp.set_defaults(func=cmd_add)

    lp = sub.add_parser("list", help="list pending items; --all includes resolved")
    lp.add_argument("--all", action="store_true")
    lp.set_defaults(func=cmd_list)

    rp = sub.add_parser("resolve", help="mark an item resolved with a decision")
    rp.add_argument("--id", required=True)
    rp.add_argument("--decision", required=True, choices=DECISIONS)
    rp.add_argument("--note", default="")
    rp.set_defaults(func=cmd_resolve)

    cp = sub.add_parser("pending-count", help="how many items wait on a human")
    cp.set_defaults(func=cmd_pending_count)

    shp = sub.add_parser("show", help="show one item by id")
    shp.add_argument("--id", required=True)
    shp.set_defaults(func=cmd_show)

    a = p.parse_args()
    a.func(a)


if __name__ == "__main__":
    main()
