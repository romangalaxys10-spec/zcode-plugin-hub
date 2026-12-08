#!/usr/bin/env python3
"""AntiGem-style shadow-git checkpoints.

Each project gets a hidden git repository under
`~/.zcode/checkpoints/<sha16-of-path>/git`. The project's own `.git` is never
touched. Snapshots commit the working tree into that shadow repo.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

DEFAULT_EXCLUDES = """# AntiGem/ZCode checkpoints: never saved
.git/
node_modules/
.gradle/
.cxx/
__pycache__/
.venv/
venv/
.next/
.nuxt/
.turbo/
.DS_Store
.idea/
dist/
build/
target/
*.pyc
"""

NEVER = {
    "node_modules",
    ".git",
    ".gradle",
    ".cxx",
    "__pycache__",
    ".venv",
    "venv",
    ".next",
    ".nuxt",
    ".turbo",
    ".idea",
    "dist",
    "build",
    "target",
}


def die(msg: str, code: int = 2) -> None:
    print(f"checkpoints: {msg}", file=sys.stderr)
    sys.exit(code)


def run_git(git_dir: Path, work_tree: Path | None, args: list[str],
            stdin: bytes | None = None, env: dict | None = None) -> subprocess.CompletedProcess:
    cmd = ["git", f"--git-dir={git_dir}"]
    if work_tree is not None:
        cmd.append(f"--work-tree={work_tree}")
    cmd += args
    return subprocess.run(cmd, input=stdin, capture_output=True, env=env)


def store_root() -> Path:
    return Path.home() / ".zcode" / "checkpoints"


def project_key(project: Path) -> str:
    return hashlib.sha256(str(project.resolve()).encode("utf-8")).hexdigest()[:16]


def git_dir_for(project: Path) -> Path:
    return store_root() / project_key(project) / "git"


def ensure_shadow(project: Path) -> Path:
    project = project.resolve()
    if not project.is_dir():
        die(f"not a directory: {project}")
    gd = git_dir_for(project)
    gd.mkdir(parents=True, exist_ok=True)
    r = run_git(gd, None, ["rev-parse", "--is-bare-repository"])
    if r.returncode != 0 or r.stdout.strip() not in (b"true", b"false"):
        # Fresh init as a working (non-bare) repo that we only use via --work-tree.
        r2 = run_git(gd, None, ["init", "--quiet", str(gd)])
        if r2.returncode != 0:
            die("git init failed: " + r2.stderr.decode(errors="replace").strip())
        run_git(gd, None, ["config", "core.bare", "false"])
        run_git(gd, None, ["config", "core.worktree", str(project)])
    # Refresh worktree if the project moved.
    run_git(gd, None, ["config", "core.worktree", str(project)])
    exclude = gd / "info" / "exclude"
    exclude.parent.mkdir(parents=True, exist_ok=True)
    current = exclude.read_text() if exclude.exists() else ""
    if "node_modules/" not in current:
        exclude.write_text(DEFAULT_EXCLUDES)
    return gd


def snapshot(project: Path, label: str) -> None:
    project = project.resolve()
    gd = ensure_shadow(project)
    # Reject nesting the store inside the project (path-separator safe).
    store = str(store_root())
    proj = str(project).rstrip(os.sep)
    if store == proj or store.startswith(proj + os.sep):
        die("checkpoint store lives inside the project; refusing")
    # No --force: honor info/exclude (and the project's own ignore rules).
    run_git(gd, project, ["add", "-A"])
    # Unstage anything under .git of the project (paranoia).
    run_git(gd, project, ["reset", "-q", "--", ".git"])
    msg = f"checkpoint {time.strftime('%Y-%m-%d %H:%M:%S')}"
    if label:
        msg += f" {label}"
    r = run_git(gd, project, ["commit", "-q", "-m", msg, "--allow-empty"])
    if r.returncode != 0:
        die("commit failed: " + r.stderr.decode(errors="replace").strip())
    sha = run_git(gd, project, ["rev-parse", "--short", "HEAD"]).stdout.decode().strip()
    n = run_git(gd, project, ["rev-list", "--count", "HEAD"]).stdout.decode().strip()
    print(json.dumps({"ok": True, "id": sha, "count": int(n) if n.isdigit() else None, "project": str(project)}))


def list_snaps(project: Path, limit: int) -> None:
    project = project.resolve()
    gd = git_dir_for(project)
    if not gd.exists():
        print(json.dumps({"ok": True, "snapshots": [], "project": str(project)}))
        return
    fmt = "%H%x1f%h%x1f%ct%x1f%s%x1e"
    r = run_git(gd, project, ["log", f"--pretty=format:{fmt}", f"-n{limit}"])
    snaps = []
    for rec in r.stdout.decode(errors="replace").split("\x1e"):
        rec = rec.strip("\n")
        if not rec:
            continue
        parts = rec.split("\x1f")
        if len(parts) != 4:
            continue
        sha, short, ctime, subject = parts
        snaps.append({"id": short, "sha": sha, "when": int(ctime) if ctime.isdigit() else None, "label": subject})
    print(json.dumps({"ok": True, "snapshots": snaps, "project": str(project)}))


def find_sha(project: Path, ident: str) -> str:
    gd = git_dir_for(project)
    r = run_git(gd, project, ["rev-parse", "--verify", "--quiet", ident + "^{commit}"])
    if r.returncode != 0:
        die(f"unknown snapshot id: {ident}")
    return r.stdout.decode().strip()


def diff(project: Path, ident: str) -> None:
    project = project.resolve()
    gd = git_dir_for(project)
    find_sha(project, ident)
    r = run_git(gd, project, ["diff", "--stat", ident, "--"])
    sys.stdout.write(r.stdout.decode(errors="replace"))
    if not r.stdout:
        print("(no difference between the snapshot and the working tree)")


def restore(project: Path, ident: str, yes: bool) -> None:
    project = project.resolve()
    gd = git_dir_for(project)
    sha = find_sha(project, ident)
    r = run_git(gd, project, ["diff", "--stat", sha, "--"])
    stat = r.stdout.decode(errors="replace")
    if not yes:
        print("DRY RUN. Pass --yes to overwrite the working tree with this snapshot.")
        print(stat or "(working tree already matches the snapshot)")
        return
    # Overlay the snapshot's tracked files; keep files added after the snapshot.
    r = run_git(gd, project, ["checkout", sha, "--", "."])
    if r.returncode != 0:
        die("restore failed: " + r.stderr.decode(errors="replace").strip())
    print(json.dumps({"ok": True, "restored": ident, "sha": sha, "project": str(project)}))


def show(project: Path, ident: str, path: str | None) -> None:
    project = project.resolve()
    gd = git_dir_for(project)
    sha = find_sha(project, ident)
    if path:
        r = run_git(gd, project, ["show", f"{sha}:{path}"])
        sys.stdout.write(r.stdout.decode(errors="replace"))
        return
    r = run_git(gd, project, ["ls-tree", "-r", "--name-only", sha])
    sys.stdout.write(r.stdout.decode(errors="replace"))


def prune(project: Path, keep: int) -> None:
    project = project.resolve()
    gd = git_dir_for(project)
    if not gd.exists():
        print(json.dumps({"ok": True, "pruned": 0}))
        return
    keep = max(1, int(keep))
    n = run_git(gd, project, ["rev-list", "--count", "HEAD"]).stdout.decode().strip()
    count = int(n) if n.isdigit() else 0
    if count <= keep:
        run_git(gd, project, ["reflog", "expire", "--expire=now", "--all"])
        run_git(gd, project, ["gc", "--prune=now", "--quiet"])
        print(json.dumps({"ok": True, "count": count, "pruned": 0}))
        return

    # Rebuild a linear chain from the newest `keep` snapshots (same trees,
    # messages, and dates) so older commits become unreachable for gc.
    fmt = "%H%x1f%ct%x1f%s%x1e"
    r = run_git(gd, project, ["log", f"--pretty=format:{fmt}", f"-n{keep}"])
    kept = []
    for rec in r.stdout.decode(errors="replace").split("\x1e"):
        rec = rec.strip("\n")
        if not rec:
            continue
        parts = rec.split("\x1f")
        if len(parts) == 3:
            kept.append(parts)
    env = dict(os.environ)
    parent = None
    new_head = None
    for sha, ctime, subject in reversed(kept):
        cmd = ["commit-tree", f"{sha}^{{tree}}"]
        if parent:
            cmd += ["-p", parent]
        env["GIT_AUTHOR_DATE"] = env["GIT_COMMITTER_DATE"] = f"@{ctime} +0000"
        r = run_git(gd, project, cmd, stdin=subject.encode("utf-8"), env=env)
        if r.returncode != 0:
            die("prune commit-tree failed: " + r.stderr.decode(errors="replace").strip())
        parent = r.stdout.decode().strip()
        new_head = parent
    br = run_git(gd, project, ["symbolic-ref", "HEAD"])
    if br.returncode == 0 and br.stdout.strip():
        ref = br.stdout.decode().strip()
    else:
        ref = "HEAD"
    ur = run_git(gd, project, ["update-ref", ref, new_head])
    if ur.returncode != 0:
        die("prune update-ref failed: " + ur.stderr.decode(errors="replace").strip())
    run_git(gd, project, ["reflog", "expire", "--expire=now", "--all"])
    run_git(gd, project, ["gc", "--prune=now", "--quiet"])
    n = run_git(gd, project, ["rev-list", "--count", "HEAD"]).stdout.decode().strip()
    after = int(n) if n.isdigit() else None
    print(json.dumps({"ok": True, "count": after, "kept": keep,
                      "pruned": count - after if after is not None else None}))


def main() -> None:
    p = argparse.ArgumentParser(prog="checkpoints", description="AntiGem-style shadow git checkpoints")
    p.add_argument("--path", default=".", help="project directory (default: cwd)")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("snapshot", help="commit the working tree into the shadow repo")
    s.add_argument("--label", default="", help="optional label, e.g. 'before refactor'")

    l = sub.add_parser("list", help="list snapshots, newest first")
    l.add_argument("--limit", type=int, default=20)

    d = sub.add_parser("diff", help="working tree vs a snapshot")
    d.add_argument("id")

    r = sub.add_parser("restore", help="copy a snapshot's files back into the project")
    r.add_argument("id")
    r.add_argument("--yes", action="store_true", help="actually write files")

    sh = sub.add_parser("show", help="list files in a snapshot, or print one file")
    sh.add_argument("id")
    sh.add_argument("path", nargs="?", default=None)

    pr = sub.add_parser("prune", help="garbage-collect the shadow repo")
    pr.add_argument("--keep", type=int, default=30)

    a = p.parse_args()
    project = Path(a.path).resolve()
    if a.cmd == "snapshot":
        snapshot(project, a.label)
    elif a.cmd == "list":
        list_snaps(project, a.limit)
    elif a.cmd == "diff":
        diff(project, a.id)
    elif a.cmd == "restore":
        restore(project, a.id, a.yes)
    elif a.cmd == "show":
        show(project, a.id, a.path)
    elif a.cmd == "prune":
        prune(project, a.keep)


if __name__ == "__main__":
    main()
