#!/usr/bin/env python3
"""AntiGem Notes & To-dos.

Store: ~/.zcode/notes/notes.jsonl
Shape matches NotesRepository.kt: id, kind note|todo, title, text,
items[{id,text,done}], pinned, created_at, updated_at.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path


def root() -> Path:
    return Path.home() / ".zcode" / "notes"


def path() -> Path:
    return root() / "notes.jsonl"


def load() -> list[dict]:
    if not path().exists():
        return []
    out = []
    for line in path().read_text().splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out


def save(items: list[dict]) -> None:
    root().mkdir(parents=True, exist_ok=True)
    tmp = path().with_suffix(".tmp")
    tmp.write_text("".join(json.dumps(n, separators=(",", ":")) + "\n" for n in items))
    os.replace(tmp, path())


def new_id() -> str:
    return os.urandom(6).hex()


def find(items: list[dict], nid: str) -> dict:
    for n in items:
        if n.get("id") == nid:
            return n
    # Prefix match for convenience
    hits = [n for n in items if n.get("id", "").startswith(nid)]
    if len(hits) == 1:
        return hits[0]
    print(f"notes: no unique id {nid}", file=sys.stderr)
    sys.exit(2)


def cmd_add(args) -> None:
    now = int(time.time())
    note = {
        "id": new_id(),
        "kind": "todo" if args.todo else "note",
        "title": args.title,
        "text": args.text or "",
        "items": [],
        "pinned": False,
        "created_at": now,
        "updated_at": now,
    }
    items = load()
    items.append(note)
    save(items)
    print(json.dumps({"ok": True, "note": note}))


def cmd_list(args) -> None:
    items = load()
    if args.kind:
        items = [n for n in items if n.get("kind") == args.kind]
    if args.query:
        q = args.query.lower()
        items = [
            n
            for n in items
            if q in n.get("title", "").lower()
            or q in n.get("text", "").lower()
            or any(q in i.get("text", "").lower() for i in n.get("items", []))
        ]
    items.sort(key=lambda n: (not n.get("pinned"), -n.get("updated_at", 0)))
    if args.limit:
        items = items[: args.limit]
    print(json.dumps({"ok": True, "notes": items, "count": len(items)}))


def cmd_get(args) -> None:
    items = load()
    print(json.dumps({"ok": True, "note": find(items, args.id)}))


def cmd_update(args) -> None:
    items = load()
    n = find(items, args.id)
    if args.title is not None:
        n["title"] = args.title
    if args.text is not None:
        n["text"] = args.text
    if args.pin is not None:
        n["pinned"] = args.pin
    n["updated_at"] = int(time.time())
    save(items)
    print(json.dumps({"ok": True, "note": n}))


def cmd_delete(args) -> None:
    items = load()
    n = find(items, args.id)
    items.remove(n)
    save(items)
    print(json.dumps({"ok": True, "deleted": n["id"]}))


def cmd_item(args) -> None:
    items = load()
    n = find(items, args.id)
    if n.get("kind") != "todo":
        n["kind"] = "todo"
    text = getattr(args, "text", None) or args.text_or_item
    item_id = getattr(args, "item_id", None) or args.text_or_item
    if args.op == "add":
        n.setdefault("items", []).append({"id": new_id(), "text": text, "done": False})
    elif args.op == "toggle":
        for i in n.get("items", []):
            if i["id"].startswith(item_id) or i["text"] == item_id:
                i["done"] = not i.get("done", False)
                break
        else:
            print(f"notes: no item {item_id}", file=sys.stderr)
            sys.exit(2)
    elif args.op == "rm":
        n["items"] = [i for i in n.get("items", []) if not (i["id"].startswith(item_id) or i["text"] == item_id)]
    n["updated_at"] = int(time.time())
    save(items)
    print(json.dumps({"ok": True, "note": n}))


def main() -> None:
    p = argparse.ArgumentParser(prog="notes", description="AntiGem Notes & To-dos")
    sub = p.add_subparsers(dest="cmd", required=True)

    a = sub.add_parser("add")
    a.add_argument("--title", required=True)
    a.add_argument("--text", default="")
    a.add_argument("--todo", action="store_true")

    l = sub.add_parser("list")
    l.add_argument("--query", default=None)
    l.add_argument("--kind", choices=["note", "todo"], default=None)
    l.add_argument("--limit", type=int, default=20)

    g = sub.add_parser("get")
    g.add_argument("id")

    u = sub.add_parser("update")
    u.add_argument("id")
    u.add_argument("--title", default=None)
    u.add_argument("--text", default=None)
    u.add_argument("--pin", choices=["true", "false"], default=None)

    d = sub.add_parser("delete")
    d.add_argument("id")

    i = sub.add_parser("item")
    i.add_argument("id")
    i.add_argument("op", choices=["add", "toggle", "rm"])
    i.add_argument("text_or_item", help="item text (add) or id/text (toggle/rm)")

    def route(args):
        if args.cmd == "item":
            if args.op == "add":
                cmd_item(args)
            else:
                # reuse text_or_item as item_id
                args.item_id = args.text_or_item
                cmd_item(args)
        else:
            globals()[f"cmd_{args.cmd}"](args)

    args = p.parse_args()
    route(args)


if __name__ == "__main__":
    main()
