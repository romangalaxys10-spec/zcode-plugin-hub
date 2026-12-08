#!/usr/bin/env python3
"""Manage git worktrees for swarm runs: create/list/remove/prune and run tests inside one."""
import argparse, json, subprocess, sys, os

def git(repo, *args, timeout=60):
    r = subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, timeout=timeout)
    return r.returncode, r.stdout.strip(), r.stderr.strip()

def _toplevel(repo):
    rc, out, err = git(repo, "rev-parse", "--show-toplevel")
    if rc != 0:
        return None, err or "not a git repo: %s" % repo
    return os.path.realpath(out), None

def _branch_exists(repo, branch):
    rc, _, _ = git(repo, "rev-parse", "--verify", "--quiet", "refs/heads/%s" % branch)
    return rc == 0

def cmd_create(a):
    top, err = _toplevel(a.repo)
    if top is None:
        print(json.dumps({"ok": False, "error": err}))
        return 1
    if os.path.isabs(a.path):
        target = os.path.realpath(a.path)
    else:
        target = os.path.realpath(os.path.join(top, a.path))
    if target == top or target.startswith(top + os.sep):
        if not a.force:
            print(json.dumps({"ok": False, "error": "refusing worktree inside the repo (%s); pick a path outside it, or pass --force" % top}))
            return 1
    exists = _branch_exists(a.repo, a.branch)
    if exists and not a.force:
        print(json.dumps({"ok": False, "error": "branch already exists: %s; pass --force to check it out in this worktree" % a.branch}))
        return 1
    if exists:
        rc, out, err = git(a.repo, "worktree", "add", a.path, a.branch)
    else:
        rc, out, err = git(a.repo, "worktree", "add", a.path, "-b", a.branch)
    if rc != 0:
        print(json.dumps({"ok": False, "error": err or out}))
        return 1
    print(json.dumps({"ok": True, "path": os.path.abspath(a.path), "branch": a.branch}))
    return 0

def cmd_list(a):
    rc, out, err = git(a.repo, "worktree", "list", "--porcelain")
    if rc != 0:
        print(json.dumps({"ok": False, "error": err}))
        return 1
    trees, cur = [], {}
    for line in out.splitlines():
        if line.startswith("worktree "):
            cur = {"path": line.split(" ", 1)[1]}
        elif line.startswith("HEAD "):
            cur["head"] = line.split(" ", 1)[1][:12]
        elif line.startswith("branch "):
            cur["branch"] = line.split(" ", 1)[1].rsplit("/", 1)[-1]
        elif line == "":
            if cur:
                trees.append(cur)
            cur = {}
    if cur:
        trees.append(cur)
    print(json.dumps({"ok": True, "worktrees": trees}))
    return 0

def cmd_remove(a):
    if os.path.isdir(a.path):
        rc, out, err = git(a.path, "status", "--porcelain")
        if rc == 0 and out.strip() and not a.force:
            print(json.dumps({"ok": False, "error": "worktree is dirty; pass --force to remove anyway"}))
            return 1
    if a.force:
        rc, out, err = git(a.repo, "worktree", "remove", "--force", a.path)
    else:
        rc, out, err = git(a.repo, "worktree", "remove", a.path)
    print(json.dumps({"ok": rc == 0, "error": err or None}))
    return 0 if rc == 0 else 1

def cmd_prune(a):
    rc, out, err = git(a.repo, "worktree", "prune")
    print(json.dumps({"ok": rc == 0, "error": err or None}))
    return 0 if rc == 0 else 1

def cmd_test(a):
    if not os.path.isdir(a.path):
        print(json.dumps({"ok": False, "error": "no such worktree: %s" % a.path}))
        return 2
    try:
        r = subprocess.run(a.cmd, cwd=a.path, shell=True,
                           capture_output=True, text=True, timeout=a.timeout)
        tail = "\n".join((r.stdout + r.stderr).splitlines()[-10:])
        print(json.dumps({"ok": r.returncode == 0, "exit": r.returncode,
                          "tail": tail}))
        return 0 if r.returncode == 0 else 1
    except subprocess.TimeoutExpired:
        print(json.dumps({"ok": False, "error": "timeout after %ss" % a.timeout}))
        return 3

def main():
    ap = argparse.ArgumentParser(description="swarm worktree tool")
    sub = ap.add_subparsers(dest="c", required=True)

    p = sub.add_parser("create"); p.add_argument("--repo", default="."); p.add_argument("--path", required=True); p.add_argument("--branch", required=True); p.add_argument("--force", action="store_true"); p.set_defaults(f=cmd_create)
    p = sub.add_parser("list"); p.add_argument("--repo", default="."); p.set_defaults(f=cmd_list)
    p = sub.add_parser("remove"); p.add_argument("--repo", default="."); p.add_argument("--path", required=True); p.add_argument("--force", action="store_true"); p.set_defaults(f=cmd_remove)
    p = sub.add_parser("prune"); p.add_argument("--repo", default="."); p.set_defaults(f=cmd_prune)
    p = sub.add_parser("test"); p.add_argument("--path", required=True); p.add_argument("--timeout", type=int, default=300); p.add_argument("cmd"); p.set_defaults(f=cmd_test)

    a = ap.parse_args()
    sys.exit(a.f(a))

if __name__ == "__main__":
    main()
