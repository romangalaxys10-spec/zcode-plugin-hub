#!/usr/bin/env python3
"""repo-superagent: team-oriented GitHub superagent, local stdlib CLI.

Philosophy (deepseek-ai/dsh-superagent-prototype, MIT): take as little
human attention as possible, give as much value as possible. Concretely:
act only when an allowlisted person asks with the trigger phrase, speak
only when a person must act or can use a result, and default to dry-run.

States: requested -> planning -> working -> needs_human | shipping
        -> done | failed | ignored | dry_run
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path

PROG = "repo-superagent"
HOME_DIR = Path.home() / ".zcode" / "repo-superagent"
CONFIG_PATH = HOME_DIR / "config.json"
STATE_PATH = HOME_DIR / "state.json"
ITEMS_PATH = HOME_DIR / "items.jsonl"
REPOS_ROOT = Path.home() / ".zcode" / "repo-superagent" / "repos"
CHECKPOINTS_PY = Path.home() / ".zcode" / "workspace" / "default" / "plugins" / "checkpoints" / "skills" / "checkpoints" / "scripts" / "checkpoints.py"

STATES = ["requested", "planning", "working", "needs_human",
          "shipping", "done", "failed", "ignored", "dry_run"]

DEFAULT_CONFIG = {
    "repos": [],
    "gh": True,
    "github_token_path": "",
    "allowlist": [],
    "trigger": "@superagent",
    "max_concurrent": 2,
    "dry_run": True,
    "proactive_rules": []
}


def die(msg: str, code: int = 2) -> None:
    print(f"{PROG}: {msg}", file=sys.stderr)
    sys.exit(code)


def out(obj) -> None:
    print(json.dumps(obj, indent=2, ensure_ascii=False))


def now_ts() -> int:
    return int(time.time())


# ---------- config / state / ledger ----------

def load_config() -> dict:
    if not CONFIG_PATH.exists():
        die("no config. Run: python3 superagent.py init")
    cfg = json.loads(CONFIG_PATH.read_text())
    merged = dict(DEFAULT_CONFIG)
    merged.update(cfg)
    return merged


def load_state() -> dict:
    if STATE_PATH.exists():
        return json.loads(STATE_PATH.read_text())
    return {"cursors": {}}


def save_state(state: dict) -> None:
    HOME_DIR.mkdir(parents=True, exist_ok=True)
    tmp = STATE_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=1))
    os.replace(tmp, STATE_PATH)


def load_items() -> list[dict]:
    if not ITEMS_PATH.exists():
        return []
    items = []
    for line in ITEMS_PATH.read_text().splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            items.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return items


def save_item(item: dict) -> None:
    """Upsert one item in the JSONL ledger (rewrite whole file, keep it small)."""
    HOME_DIR.mkdir(parents=True, exist_ok=True)
    items = load_items()
    for i, it in enumerate(items):
        if it.get("id") == item["id"]:
            items[i] = item
            break
    else:
        items.append(item)
    tmp = ITEMS_PATH.with_suffix(".tmp")
    tmp.write_text("".join(json.dumps(it, separators=(",", ":")) + "\n" for it in items))
    os.replace(tmp, ITEMS_PATH)


def find_item(item_id: str) -> dict:
    for it in load_items():
        if it.get("id") == item_id:
            return it
    die(f"unknown item id: {item_id}")


def new_item_id(owner: str, repo: str, ref: str) -> str:
    digest = hashlib.sha1(f"{owner}/{repo}:{ref}".encode()).hexdigest()[:6]
    return f"{owner}_{repo}_{digest}"


def request_hash(owner: str, repo: str, kind: str, number: int, user: str,
                 text: str, comment_id: str) -> str:
    payload = f"{owner}/{repo}|{kind}|{number}|{user}|{comment_id}|{text[:2000]}"
    return hashlib.sha1(payload.encode()).hexdigest()[:12]


# ---------- github access ----------

def github_token(cfg: dict) -> str:
    tp = cfg.get("github_token_path") or ""
    if tp and Path(tp).exists():
        return Path(tp).read_text().strip()
    env = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if env:
        return env.strip()
    return ""


def gh_available(cfg: dict) -> bool:
    if not cfg.get("gh", True):
        return False
    return shutil.which("gh") is not None


def gh_authed() -> bool:
    r = subprocess.run(["gh", "auth", "status"], capture_output=True, text=True)
    return r.returncode == 0


def gh_run(args: list[str], timeout: int = 120) -> tuple[int, str, str]:
    r = subprocess.run(["gh"] + args, capture_output=True, text=True, timeout=timeout)
    return r.returncode, r.stdout.strip(), r.stderr.strip()


def api_get(cfg: dict, path: str) -> list[dict] | dict:
    """GET a GitHub API path via gh api or urllib. Returns parsed JSON."""
    if gh_available(cfg) and gh_authed():
        rc, so, se = gh_run(["api", "--paginate", path])
        if rc != 0:
            die(f"gh api {path} failed: {se or so}")
        return json.loads(so) if so.strip() else []
    token = github_token(cfg)
    if not token:
        die("no GitHub access: gh not authenticated and no token. "
            "Run `gh auth login` or set github_token_path in config.")
    import urllib.request
    url = "https://api.github.com" + path
    req = urllib.request.Request(url, headers={
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
    })
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return json.loads(resp.read())
    except Exception as e:
        die(f"GitHub API {path} failed: {e}")


def gh_comment(cfg: dict, owner: str, repo: str, kind: str, number: int, body: str) -> None:
    if not (gh_available(cfg) and gh_authed()):
        die("posting to GitHub requires authenticated gh")
    if kind == "issue":
        rc, so, se = gh_run(["issue", "comment", str(number), "--repo", f"{owner}/{repo}",
                             "--body", body])
    else:
        rc, so, se = gh_run(["pr", "comment", str(number), "--repo", f"{owner}/{repo}",
                             "--body", body])
    if rc != 0:
        die(f"gh {kind} comment failed: {se or so}")


# ---------- request filter ----------

def filter_request(cfg: dict, text: str, user: str) -> dict:
    """Pure filter. Valid only if trigger present AND author allowlisted."""
    trigger = (cfg.get("trigger") or "@superagent").strip()
    has_trigger = trigger in (text or "")
    allowlist = [str(u).lower() for u in (cfg.get("allowlist") or [])]
    on_allowlist = str(user).lower() in allowlist
    reasons = []
    if not has_trigger:
        reasons.append("no trigger")
    if not allowlist:
        reasons.append("allowlist empty")
    elif not on_allowlist:
        reasons.append("author not allowlisted")
    return {"valid": has_trigger and on_allowlist, "reasons": reasons}


def is_question(text: str) -> bool:
    t = (text or "").strip()
    if not t:
        return False
    if "?" in t:
        return True
    head = t.lower().split("\n", 1)[0].strip()
    return bool(re.match(r"^(who|what|which|why|how|when|where|can|could|should|would|will|is|are|do|does)\b", head))


# ---------- repos / worktrees ----------

def ensure_repo(cfg: dict, owner: str, repo: str) -> str:
    """Clone repo under REPOS_ROOT if missing. Returns local path."""
    dest = REPOS_ROOT / f"{owner}-{repo}"
    if dest.exists():
        rc = subprocess.run(["git", "-C", str(dest), "fetch", "origin"],
                            capture_output=True, text=True, timeout=120)
        return str(dest)
    REPOS_ROOT.mkdir(parents=True, exist_ok=True)
    url = f"https://github.com/{owner}/{repo}.git"
    r = subprocess.run(["git", "clone", "--quiet", url, str(dest)],
                       capture_output=True, text=True, timeout=600)
    if r.returncode != 0:
        die(f"git clone failed for {owner}/{repo}: {r.stderr.strip()}")
    return str(dest)


def snapshot_checkpoints(repo_path: str) -> str:
    """Snapshot with the checkpoints plugin if present. Returns note."""
    if not CHECKPOINTS_PY.exists():
        return "checkpoints.py not found; skipped snapshot"
    r = subprocess.run([sys.executable, str(CHECKPOINTS_PY), "snapshot",
                        "--label", f"superagent-{now_ts()}"],
                       cwd=repo_path, capture_output=True, text=True, timeout=120)
    if r.returncode != 0:
        return f"snapshot failed: {r.stderr.strip()[:200]}"
    m = re.search(r'"id"\s*:\s*"([0-9a-f]+)"', r.stdout)
    return f"snapshot {m.group(1) if m else 'created'}"


def create_worktree(repo_path: str, item_id: str) -> tuple[str, str, str]:
    """Create work/<item-id> on superagent/<item-id>. Returns (path, head_before, base_branch)."""
    base = repo_path
    wt = Path(repo_path) / "work" / item_id
    branch = f"superagent/{item_id}"
    if wt.exists():
        return str(wt), subprocess.run(["git", "-C", str(wt), "rev-parse", "HEAD"],
                                       capture_output=True, text=True).stdout.strip(), branch
    r = subprocess.run(["git", "-C", repo_path, "worktree", "add", "-b", branch,
                       str(wt)], capture_output=True, text=True, timeout=120)
    if r.returncode != 0:
        die(f"worktree create failed: {r.stderr.strip() or r.stdout.strip()}")
    head = subprocess.run(["git", "-C", str(wt), "rev-parse", "HEAD"],
                          capture_output=True, text=True).stdout.strip()
    return str(wt), head, branch


def write_brief(wt_path: str, item: dict) -> str:
    """Write superagent-brief.md into the worktree. Returns the brief text."""
    head = f"# Brief {item['id']}\n\nRepo: {item['repo_ref']}\nRequester: {item['requester']}\n"
    head += f"\n## Issue: {item.get('title', '')}\n\n"
    body = (item.get("body") or "").strip()
    if body:
        head += body + "\n\n"
    comments = item.get("comments") or []
    if comments:
        head += "## Last comments\n\n"
        for c in comments[-5:]:
            head += f"### {c.get('user', '?')}\n\n{c.get('text', '')}\n\n"
    brief = head.rstrip() + "\n"
    Path(wt_path, "superagent-brief.md").write_text(brief)
    return brief


# ---------- commands ----------

def cmd_init(args) -> int:
    HOME_DIR.mkdir(parents=True, exist_ok=True)
    if CONFIG_PATH.exists() and not args.force:
        die(f"config exists at {CONFIG_PATH}. Re-run with --force to overwrite.")
    cfg = dict(DEFAULT_CONFIG)
    if args.repo:
        for spec in args.repo:
            m = re.match(r"^([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)$", spec)
            if not m:
                die(f"repo must be owner/name: {spec}")
            cfg["repos"].append({"owner": m.group(1), "repo": m.group(2)})
    if args.user:
        cfg["allowlist"] = [u.strip() for u in args.user if u.strip()]
    if args.token:
        cfg["github_token_path"] = args.token
        cfg["gh"] = False
    tmp = CONFIG_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(cfg, indent=2) + "\n")
    os.replace(tmp, CONFIG_PATH)
    os.chmod(CONFIG_PATH, 0o600)
    out({"ok": True, "config_path": str(CONFIG_PATH), "mode": "0600",
         "dry_run": cfg["dry_run"], "repos": cfg["repos"],
         "allowlist": cfg["allowlist"]})
    return 0


def cmd_poll(args) -> int:
    cfg = load_config()
    if not cfg["repos"]:
        die("no repos in config. Add repos with: init --repo owner/name")
    state = load_state()
    items = load_items()
    active = [it for it in items if it["state"] in ("requested", "planning",
                                                     "working", "needs_human", "shipping")]
    if len(active) >= cfg.get("max_concurrent", 2):
        print(f"{PROG}: {len(active)} active items, max_concurrent "
              f"{cfg.get('max_concurrent', 2)} reached; skipping new requests this poll.",
              file=sys.stderr)

    created, ignored = [], []
    at_capacity = len(active) >= cfg.get("max_concurrent", 2)

    # Re-queue: drop ignore stubs that were only deferred because
    # max_concurrent was full, so the poll below can recreate them as
    # real requested items once there is capacity.
    requeued = 0
    if not at_capacity:
        kept = []
        for it in items:
            if it.get("state") == "ignored" and \
                    "deferred: max_concurrent reached" in (it.get("reasons") or []):
                requeued += 1
                continue
            kept.append(it)
        if requeued:
            items = kept
            HOME_DIR.mkdir(parents=True, exist_ok=True)
            tmp = ITEMS_PATH.with_suffix(".tmp")
            tmp.write_text("".join(json.dumps(it, separators=(",", ":")) + "\n" for it in items))
            os.replace(tmp, ITEMS_PATH)

    for rep in cfg["repos"]:
        owner, repo = rep["owner"], rep["repo"]
        ref = f"{owner}/{repo}"
        cursor_key = f"{ref}:issues"
        seen_hashes = {it.get("request_hash") for it in items if it.get("request_hash")}

        if gh_available(cfg) and gh_authed():
            rc, so, se = gh_run(["api", "--paginate",
                                 f"/repos/{ref}/issues?state=open&per_page=100"])
            payload = json.loads(so) if rc == 0 and so.strip() else []
            if rc != 0:
                print(f"{PROG}: issues for {ref}: gh api failed ({se or so})", file=sys.stderr)
                continue
        else:
            payload = api_get(cfg, f"/repos/{ref}/issues?state=open&per_page=100")

        for issue in payload:
            num = issue.get("number")
            ts = (issue.get("created_at") or "")[:19]
            body = (issue.get("title", "") or "") + "\n" + (issue.get("body", "") or "")
            author = (issue.get("user") or {}).get("login", "")
            verdict = filter_request(cfg, body, author)
            if verdict["valid"]:
                h = request_hash(owner, repo, "issue", num, author, body, "")
                if h not in seen_hashes:
                    if at_capacity:
                        ignored.append({"repo": ref, "ref": f"issue:{num}", "user": author,
                                        "reasons": ["deferred: max_concurrent reached"],
                                        "ts": now_ts()})
                    else:
                        created.append(make_item(cfg, ref, num, "issue", author, issue, []))
                        seen_hashes.add(h)
                        if len(active) + len(created) >= cfg.get("max_concurrent", 2):
                            at_capacity = True
            elif has_trigger_only(cfg, body):
                ignored.append({"repo": ref, "ref": f"issue:{num}", "user": author,
                                "reasons": verdict["reasons"], "ts": now_ts()})
            if ts:
                state["cursors"][cursor_key] = max(state["cursors"].get(cursor_key, ""), ts)

        # issue + PR comments (the issues API includes PRs)
        ckey = f"{ref}:comments"
        cafter = state["cursors"].get(ckey)
        if gh_available(cfg) and gh_authed():
            rc, so, se = gh_run(["api", "--paginate",
                                 f"/repos/{ref}/issues?per_page=100&state=open"])
            issue_nums = [i.get("number") for i in
                          (json.loads(so) if rc == 0 and so.strip() else [])]
        else:
            payload2 = api_get(cfg, f"/repos/{ref}/issues?state=open&per_page=100")
            issue_nums = [i.get("number") for i in payload2]

        for num in issue_nums:
            if gh_available(cfg) and gh_authed():
                rc, so, se = gh_run(["api", f"/repos/{ref}/issues/{num}/comments?per_page=100"])
                comments = json.loads(so) if rc == 0 and so.strip() else []
            else:
                comments = api_get(cfg, f"/repos/{ref}/issues/{num}/comments?per_page=100")
            if not isinstance(comments, list):
                continue
            for c in comments:
                cts = (c.get("created_at") or "")[:19]
                if cafter and cts and cts <= cafter:
                    continue
                text = c.get("body") or ""
                user = (c.get("user") or {}).get("login", "")
                v = filter_request(cfg, text, user)
                cid = str(c.get("id", ""))
                if v["valid"]:
                    h = request_hash(owner, repo, "comment", num, user, text, cid)
                    if h not in seen_hashes:
                        seen_hashes.add(h)
                        if at_capacity:
                            ignored.append({"repo": ref, "ref": f"issue:{num}:comment:{cid}",
                                            "user": user, "reasons": ["deferred: max_concurrent reached"],
                                            "ts": now_ts()})
                        else:
                            # gather last 5 comments for the brief
                            recent = [{"user": (x.get("user") or {}).get("login", "?"),
                                      "text": x.get("body") or ""}
                                     for x in comments[-5:]]
                            created.append(make_item(cfg, ref, num, "comment", user,
                                                     {"title": text.splitlines()[0][:200],
                                                      "body": text, "cid": cid},
                                                     recent))
                            if len(active) + len(created) >= cfg.get("max_concurrent", 2):
                                at_capacity = True
                else:
                    ignored.append({"repo": ref, "ref": f"issue:{num}:comment:{cid}",
                                    "user": user, "reasons": v["reasons"], "ts": now_ts()})
                if cts:
                    state["cursors"][ckey] = max(state["cursors"].get(ckey, ""), cts)

    for it in created:
        save_item(it)
    for ig in ignored:
        rec = {"id": "ignored-" + hashlib.sha1(
            json.dumps(ig, sort_keys=True).encode()).hexdigest()[:10],
               "state": "ignored", "created_at": ig["ts"], "updated_at": ig["ts"],
               **ig}
        if not any(x.get("id") == rec["id"] for x in load_items()):
            save_item(rec)

    # proactive rules: dry-run only, never comment
    proactive = []
    for rule in cfg.get("proactive_rules") or []:
        desc = json.dumps(rule, sort_keys=True)[:300]
        proactive.append({"rule": desc, "would": "record intent only; dry-run by policy"})
    save_state(state)
    out({"ok": True, "new_items": [it["id"] for it in created],
         "new_item_records": created, "ignored": ignored,
         "requeued_deferred": requeued,
         "proactive_recorded": proactive, "active": len(active)})
    return 0


def has_trigger_only(cfg: dict, text: str) -> bool:
    return (cfg.get("trigger") or "@superagent") in (text or "")


def make_item(cfg: dict, ref: str, num: int, kind: str, user: str,
               issue: dict, comments: list[dict]) -> dict:
    owner, repo = ref.split("/", 1)
    item_id = new_item_id(owner, repo, f"{kind}:{num}:{user}")
    if kind == "issue":
        text = (issue.get("title", "") or "") + "\n" + (issue.get("body", "") or "")
        cid = ""
    else:
        # Hash the same fields cmd_poll hashed: comment body + comment id.
        text = issue.get("body") or ""
        cid = str(issue.get("cid") or "")
    h = request_hash(owner, repo, kind, num, user, text, cid)
    item = {
        "id": item_id,
        "state": "requested",
        "repo_ref": ref,
        "issue_number": num,
        "kind": kind,
        "requester": user,
        "title": (issue.get("title") or "")[:200],
        "body": (issue.get("body") or "")[:4000],
        "comments": comments[-5:] if kind == "comment" else [],
        "request_hash": h,
        "question": is_question(text),
        "dry_run_default": bool(cfg.get("dry_run", True)),
        "created_at": now_ts(),
        "updated_at": now_ts(),
    }
    return item


def cmd_list(args) -> int:
    items = load_items()
    if args.state:
        if args.state not in STATES:
            die(f"state must be one of {STATES}")
        items = [it for it in items if it.get("state") == args.state]
    out({"ok": True, "count": len(items), "items": items})
    return 0


def cmd_show(args) -> int:
    item = find_item(args.id)
    extra = {}
    wt = item.get("worktree")
    if wt and Path(wt).exists():
        r = subprocess.run(["git", "-C", wt, "log", "--oneline",
                            f"{item.get('head_before') or 'HEAD'}..HEAD"],
                           capture_output=True, text=True)
        extra["commits"] = r.stdout.strip().splitlines()
        extra["branch"] = f"superagent/{item['id']}"
    out({"ok": True, "item": item, **extra})
    return 0


def cmd_work(args) -> int:
    item = find_item(args.id)
    if item["state"] == "ignored":
        die("item is ignored (request not valid). Nothing to work.")
    repo_path = ensure_repo(load_config(), *item["repo_ref"].split("/", 1))
    snap = snapshot_checkpoints(repo_path)
    wt, head_before, branch = create_worktree(repo_path, item["id"])
    brief = write_brief(wt, item)
    item["worktree"] = wt
    item["head_before"] = head_before
    item["snapshot"] = snap
    item["updated_at"] = now_ts()

    if not args.exec:
        item["state"] = "needs_human" if item.get("question") else "planning"
        save_item(item)
        note = ("brief written; silence while working. Question detected: one "
                "structured question is waiting (needs_human)."
                if item.get("question") else
                "brief written; silence while working. Awaiting operator: "
                "run with --exec CMD.")
        out({"ok": True, "item": item, "brief": brief, "worktree": wt,
             "note": note})
        return 0

    # exec: run operator-supplied local command in the worktree
    item["state"] = "working"
    save_item(item)
    print(f"1) {item['id']}: running exec in {wt} (silence until done).", file=sys.stderr)
    r = subprocess.run(args.exec, shell=True, cwd=wt, capture_output=True,
                       text=True, timeout=args.timeout)
    tail = "\n".join((r.stdout + r.stderr).splitlines()[-12:])
    head_after = subprocess.run(["git", "-C", wt, "rev-parse", "HEAD"],
                                capture_output=True, text=True).stdout.strip()
    produced_commits = head_after != head_before
    item["exec_exit"] = r.returncode
    item["exec_tail"] = tail[-2000:]
    item["updated_at"] = now_ts()

    if r.returncode != 0:
        item["state"] = "failed"
        save_item(item)
        out({"ok": False, "item": item, "tail": tail,
             "note": "exec failed; item marked failed. One question: retry with a fixed command?"})
        return 1

    if produced_commits:
        cfg = load_config()
        ref = item["repo_ref"]
        pr_title = f"superagent/{item['id']}: {item.get('title', '')}"[:80]
        ship_argv = [
            ["git", "-C", wt, "push", "-u", "origin", branch],
            ["gh", "pr", "create", "--repo", ref, "--head", branch,
             "--title", pr_title, "--body", item.get("title", "")],
        ]
        ship_cmds = [" ".join(shlex.quote(a) for a in argv) for argv in ship_argv]
        item["ship_commands"] = ship_cmds
        item["state"] = "shipping"
        if args.ship:
            if cfg.get("dry_run", True):
                item["state"] = "dry_run"
            else:
                for argv in ship_argv:
                    cr = subprocess.run(argv, capture_output=True,
                                        text=True, timeout=300)
                    if cr.returncode != 0:
                        item["state"] = "failed"
                        item["ship_error"] = cr.stderr.strip()[-500:]
                        save_item(item)
                        out({"ok": False, "item": item, "tail": tail,
                             "note": f"ship step failed: {cr.stderr.strip()[:200]}"})
                        return 1
                item["state"] = "done"
        save_item(item)
        comment_note = ""
        if args.comment:
            if cfg.get("dry_run", True):
                comment_note = " --comment requested but dry_run=true: comment NOT posted."
                item["comment_requested"] = True
                save_item(item)
            else:
                summary = f"superagent {item['id']}: {item.get('title','')} -> " + (
                    "PR created" if args.ship else "commits ready")
                gh_comment(cfg, *ref.split("/", 1),
                           "pr" if args.ship else "issue",
                           item.get("issue_number", 0),
                           f"@{item.get('requester')} {summary} ({branch})")
                comment_note = f" Follow-up comment posted to {ref}."
        out({"ok": True, "item": item, "tail": tail,
             "ship_commands": ship_cmds,
             "note": "commits produced." + ("" if args.ship and not cfg.get("dry_run") else
                 " Commands printed for the human to run (dry-run or no --ship).") + comment_note})
    else:
        item["state"] = "working"
        save_item(item)
        out({"ok": True, "item": item, "tail": tail,
             "note": "exec succeeded but produced no commits. Item stays working."})
    return 0


def cmd_resolve(args) -> int:
    item = find_item(args.id)
    target = "done" if args.ok else "failed"
    if item["state"] not in ("planning", "needs_human", "working", "shipping",
                             "failed", "dry_run"):
        die(f"cannot resolve from state {item['state']}")
    item["state"] = target
    item["note"] = (args.note or "")[:500]
    item["updated_at"] = now_ts()
    save_item(item)
    out({"ok": True, "item": item})
    return 0


def cmd_dryrun_list(args) -> int:
    items = [it for it in load_items()
             if it.get("state") in ("dry_run", "needs_human", "ignored")]
    out({"ok": True, "count": len(items), "items": items,
         "note": "dry_run: recorded what would have happened; nothing posted to GitHub."})
    return 0


def cmd_filter(args) -> int:
    cfg = load_config()
    verdict = filter_request(cfg, args.text, args.user)
    out({"ok": True, "verdict": verdict, "trigger": cfg.get("trigger"),
         "allowlist": cfg.get("allowlist"), "user": args.user})
    return 0


def cmd_config_path(args) -> int:
    print(str(CONFIG_PATH))
    return 0


def main() -> None:
    p = argparse.ArgumentParser(prog=PROG, description="team-oriented GitHub superagent (local, dry-run default)")
    sub = p.add_subparsers(dest="cmd")

    a = sub.add_parser("init", help="write 0600 config")
    a.add_argument("--repo", action="append", help="owner/name, repeatable")
    a.add_argument("--user", action="append", help="allowlisted GitHub login, repeatable")
    a.add_argument("--token", default="", help="path to a file containing a GitHub token")
    a.add_argument("--force", action="store_true")

    sub.add_parser("poll", help="fetch new requests since cursor, filter, create items")
    l = sub.add_parser("list", help="list work items")
    l.add_argument("--state", default="", help="filter by state")
    s = sub.add_parser("show", help="show one item")
    s.add_argument("id")
    w = sub.add_parser("work", help="work one item")
    w.add_argument("id")
    w.add_argument("--exec", default="", help="local command to run in the worktree")
    w.add_argument("--ship", action="store_true", help="run push/PR commands if not dry_run")
    w.add_argument("--comment", action="store_true",
                   help="post a follow-up comment to GitHub when exec succeeds (only if not dry_run)")
    w.add_argument("--timeout", type=int, default=600)
    r = sub.add_parser("resolve", help="close an item")
    r.add_argument("id")
    r.add_argument("--note", default="")
    r.add_argument("--ok", action="store_true", help="mark done; default is failed")
    sub.add_parser("dryrun-list", help="list dry_run/needs_human/ignored items")
    f = sub.add_parser("filter", help="test the request filter without network")
    f.add_argument("--text", required=True)
    f.add_argument("--user", required=True)
    sub.add_parser("config-path", help="print the config path")

    args = p.parse_args()
    if not args.cmd:
        p.print_help()
        sys.exit(0)
    handlers = {"init": cmd_init, "poll": cmd_poll, "list": cmd_list, "show": cmd_show,
                "work": cmd_work, "resolve": cmd_resolve, "dryrun-list": cmd_dryrun_list,
                "filter": cmd_filter, "config-path": cmd_config_path}
    sys.exit(handlers[args.cmd](args))


if __name__ == "__main__":
    main()
