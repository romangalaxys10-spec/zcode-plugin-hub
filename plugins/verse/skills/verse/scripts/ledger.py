#!/usr/bin/env python3
"""ledger.py — append-only evidence ledger for VERSE harness discipline.

The agent layer (the LLM) writes claims and experiment records here; the
ledger derives status mechanically (the data model is vendored claims.py
from wzekai/VERSE, MIT). A claim is VERIFIED only when an executed
experiment record supports it and none refutes it. Nothing here calls a
model or the network.

Store: $VERSE_HOME/claims.jsonl (one claim object per line, atomic rewrites
for evidence appends). Default $VERSE_HOME = ~/.verse.

Usage:
  ledger.py add "statement" [--task ID] [--tag k=v ...]
  ledger.py evidence CLAIM_ID --kind replay|ablate|substitute|fix_probe|minimize
               --setup "what was executed" --outcome "what happened"
               --verdict supports|refutes|inconclusive [--detail JSON]
  ledger.py list [--status HYPOTHESIS|VERIFIED|REFUTED]
  ledger.py show CLAIM_ID
  ledger.py stats
"""
from __future__ import annotations

import argparse
import contextlib
import fcntl
import hashlib
import json
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import claims as claims_mod  # noqa: E402

DEFAULT_HOME = Path(os.environ.get("VERSE_HOME", str(Path.home() / ".verse")))
VALID_KINDS = {"replay", "ablate", "substitute", "fix_probe", "minimize"}
VALID_VERDICTS = {"supports", "refutes", "inconclusive"}


def store() -> Path:
    p = Path(os.environ.get("VERSE_HOME", str(DEFAULT_HOME))) / "claims.jsonl"
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat()


def read_all() -> List[Dict]:
    p = store()
    if not p.exists():
        return []
    out = []
    for i, line in enumerate(p.read_text().splitlines()):
        line = line.strip()
        if not line:
            continue
        try:
            d = json.loads(line)
            if isinstance(d, dict):
                out.append(d)
        except json.JSONDecodeError:
            print(f"WARNING: skipping corrupt ledger line {i+1}", file=sys.stderr)
    return out


def write_all(rows: List[Dict]) -> None:
    """Atomic full rewrite (used only by the evidence command)."""
    p = store()
    fd, tmp = tempfile.mkstemp(dir=str(p.parent), prefix=".ledger", suffix=".tmp")
    with os.fdopen(fd, "w") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    os.replace(tmp, p)


def claim_obj(row: Dict) -> claims_mod.Claim:
    return claims_mod.Claim.from_dict(row)


def find_row(rows: List[Dict], cid: str) -> int:
    for i, r in enumerate(rows):
        if r.get("id") == cid:
            return i
    raise SystemExit(f"no claim with id {cid!r}")


@contextlib.contextmanager
def locked():
    """Exclusive lock around every mutation, so concurrent `add`/`evidence`
    (parallel tool calls, two sessions) cannot lose records. POSIX only
    (fcntl); fine for this host."""
    lock = store().with_suffix(".lock")
    lock.parent.mkdir(parents=True, exist_ok=True)
    with open(lock, "w") as lf:
        fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lf.fileno(), fcntl.LOCK_UN)


def cmd_add(args) -> None:
    tags = {}
    for t in args.tag or []:
        k, _, v = t.partition("=")
        tags[k.strip()] = v.strip()
    statement = args.statement.strip()
    basis = f"{statement}|{now_iso()}"
    cid = "v-" + hashlib.sha1(basis.encode()).hexdigest()[:8]
    c = claims_mod.Claim(statement=statement, task_id=args.task or "", tags=tags)
    row = {"id": cid, "created_at": now_iso(), **c.to_dict()}
    with locked():
        with open(store(), "a") as f:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(json.dumps({"id": cid, "status": c.status, "statement": statement}))


def cmd_evidence(args) -> None:
    if args.kind not in VALID_KINDS:
        raise SystemExit(f"--kind must be one of {sorted(VALID_KINDS)}")
    if args.verdict not in VALID_VERDICTS:
        raise SystemExit(f"--verdict must be one of {sorted(VALID_VERDICTS)}")
    detail = {}
    if args.detail:
        try:
            detail = json.loads(args.detail)
        except json.JSONDecodeError as e:
            raise SystemExit(f"--detail is not valid JSON: {e}")
    with locked():
        rows = read_all()
        i = find_row(rows, args.claim_id)
        c = claim_obj(rows[i])
        c.evidence.append(claims_mod.ExperimentRecord(
            kind=args.kind, setup=args.setup, outcome=args.outcome,
            verdict=args.verdict, task_id=rows[i].get("task_id", ""), detail=detail))
        rows[i].update(c.to_dict())
        write_all(rows)
    print(json.dumps({"id": args.claim_id, "status": c.status,
                      "n_evidence": len(c.evidence)}))


def cmd_list(args) -> None:
    rows = read_all()
    claims = [claim_obj(r) for r in rows]
    ids = [r.get("id", "?") for r in rows]
    if args.status:
        pairs = [(i, c) for i, c in zip(ids, claims) if c.status == args.status]
    else:
        pairs = list(zip(ids, claims))
    for cid, c in pairs:
        print(f"{cid}: " + claims_mod.render_claim(c).replace("\n", "\n    "))
    if not pairs:
        print(f"(0 claims{' with status ' + args.status if args.status else ''})")


def cmd_show(args) -> None:
    rows = read_all()
    i = find_row(rows, args.claim_id)
    print(f"id: {rows[i].get('id')}")
    print(claims_mod.render_claim(claim_obj(rows[i])))


def cmd_stats(_args) -> None:
    claims = [claim_obj(r) for r in read_all()]
    n_v = sum(1 for c in claims if c.status == "VERIFIED")
    n_r = sum(1 for c in claims if c.status == "REFUTED")
    print(json.dumps({
        "claims": len(claims),
        "verified": n_v,
        "hypothesis": len(claims) - n_v - n_r,
        "refuted": n_r,
        "store": str(store()),
    }))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_add = sub.add_parser("add", help="add a HYPOTHESIS claim")
    p_add.add_argument("statement")
    p_add.add_argument("--task", default="")
    p_add.add_argument("--tag", action="append", default=[])
    p_add.set_defaults(fn=cmd_add)

    p_ev = sub.add_parser("evidence", help="attach an executed experiment record")
    p_ev.add_argument("claim_id")
    p_ev.add_argument("--kind", required=True,
                      help="replay|ablate|substitute|fix_probe|minimize")
    p_ev.add_argument("--setup", required=True, help="what was executed")
    p_ev.add_argument("--outcome", required=True, help="what happened")
    p_ev.add_argument("--verdict", required=True,
                      help="supports|refutes|inconclusive")
    p_ev.add_argument("--detail", default="", help="JSON with raw numbers")
    p_ev.set_defaults(fn=cmd_evidence)

    p_ls = sub.add_parser("list", help="render claims")
    p_ls.add_argument("--status", default=None,
                      choices=["HYPOTHESIS", "VERIFIED", "REFUTED"])
    p_ls.set_defaults(fn=cmd_list)

    p_sh = sub.add_parser("show", help="render one claim")
    p_sh.add_argument("claim_id")
    p_sh.set_defaults(fn=cmd_show)

    p_st = sub.add_parser("stats", help="ledger summary")
    p_st.set_defaults(fn=cmd_stats)

    args = ap.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
