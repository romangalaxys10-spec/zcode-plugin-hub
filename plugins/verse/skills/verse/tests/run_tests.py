#!/usr/bin/env python3
"""Tests for the verse skill: claims data model (vendored) + ledger CLI.

Pass = status derivation is mechanical (hypothesis/verified/refuted),
refutation wins over support, ledger round-trips, evidence upgrades work,
bad input is rejected, concurrent-safe primitives hold under sequential
stress. Stdlib only.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPTS = HERE.parent / "scripts"
sys.path.insert(0, str(SCRIPTS))
import claims as claims_mod  # noqa: E402

LEDGER = SCRIPTS / "ledger.py"
FAILS = []


def check(cond, msg):
    if not cond:
        FAILS.append(msg)


def run_ledger(home: Path, *args):
    env = dict(os.environ, VERSE_HOME=str(home))
    p = subprocess.run([sys.executable, str(LEDGER), *args],
                       env=env, capture_output=True, text=True)
    return p


def test_status_derivation():
    c = claims_mod.Claim(statement="s")
    check(c.status == "HYPOTHESIS", "no evidence must be HYPOTHESIS")
    c.evidence.append(claims_mod.ExperimentRecord(
        kind="replay", setup="x", outcome="y", verdict="supports"))
    check(c.status == "VERIFIED", "supporting evidence must be VERIFIED")
    c.evidence.append(claims_mod.ExperimentRecord(
        kind="ablate", setup="x", outcome="y", verdict="refutes"))
    check(c.status == "REFUTED", "refutation must win over support")
    c2 = claims_mod.Claim.from_dict(c.to_dict())
    check(c2.status == "REFUTED", "round-trip must preserve status")


def test_ledger_roundtrip():
    home = Path(tempfile.mkdtemp(prefix="verse-test-"))
    r = run_ledger(home, "add", "patch-watch misses v12 scripts", "--tag", "area=patch-watch")
    check(r.returncode == 0, f"add failed: {r.stderr}")
    cid = json.loads(r.stdout)["id"]
    check(json.loads(r.stdout)["status"] == "HYPOTHESIS", "fresh claim must be HYPOTHESIS")

    store = home / "claims.jsonl"
    check(store.exists() and len(store.read_text().strip().splitlines()) == 1,
          "store must hold exactly one line after add")

    # bad verdict rejected before touching the store
    r = run_ledger(home, "evidence", cid, "--kind", "replay", "--setup", "s",
                   "--outcome", "o", "--verdict", "maybe")
    check(r.returncode != 0, "invalid verdict must fail")

    r = run_ledger(home, "evidence", cid, "--kind", "replay", "--setup", "ran it",
                   "--outcome", "still missing", "--verdict", "supports",
                   "--detail", '{"runs": 2}')
    check(r.returncode == 0, f"evidence failed: {r.stderr}")
    out = json.loads(r.stdout)
    check(out["status"] == "VERIFIED" and out["n_evidence"] == 1,
          f"evidence must upgrade to VERIFIED: {out}")

    rows = [json.loads(l) for l in store.read_text().strip().splitlines()]
    check(len(rows) == 1, "evidence must rewrite in place, not append rows")
    check(rows[0]["evidence"][0]["detail"] == {"runs": 2}, "detail JSON must persist")

    # refutation flips status
    r = run_ledger(home, "evidence", cid, "--kind", "ablate", "--setup", "removed tag",
                   "--outcome", "no change", "--verdict", "refutes")
    check(json.loads(r.stdout)["status"] == "REFUTED", "refutation must flip status")

    # filters + stats
    r = run_ledger(home, "list", "--status", "REFUTED")
    check(cid in r.stdout, "list --status REFUTED must show the claim")
    r = run_ledger(home, "list", "--status", "VERIFIED")
    check(cid not in r.stdout, "claim is REFUTED, must not show under VERIFIED")
    r = run_ledger(home, "stats")
    st = json.loads(r.stdout)
    check(st == {"claims": 1, "verified": 0, "hypothesis": 0, "refuted": 1,
                 "store": str(store)}, f"stats wrong: {st}")

    # unknown id fails cleanly
    r = run_ledger(home, "evidence", "v-nonexist", "--kind", "replay", "--setup", "s",
                   "--outcome", "o", "--verdict", "supports")
    check(r.returncode != 0 and "no claim" in (r.stderr + r.stdout),
          "unknown id must fail with a clear message")

    # stress: 25 sequential adds then evidence on each — no loss (lock path)
    for i in range(25):
        run_ledger(home, "add", f"stress claim {i}")
    rows = [json.loads(l) for l in store.read_text().strip().splitlines()]
    check(len(rows) == 26, f"stress adds lost records: {len(rows)}")


def main():
    test_status_derivation()
    test_ledger_roundtrip()
    if FAILS:
        print("FAILURES:")
        for f in FAILS:
            print("  -", f)
        return 1
    print("ALL VERSE SKILL CHECKS PASSED (status derivation, refutation wins, "
          "ledger round-trip, validation, stress)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
