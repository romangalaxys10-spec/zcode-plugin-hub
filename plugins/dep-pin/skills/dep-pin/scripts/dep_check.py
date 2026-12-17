#!/usr/bin/env python3
"""dep_check.py: dependency honesty gate.

Scans a project for package.json / requirements.txt / pyproject.toml,
collects the declared dependencies, verifies each one against the public
registry (registry.npmjs.org for npm, pypi.org for Python), fetches the
latest version, and compares it with the declared/pinned version.

Status values:
  ok               - exists, pin (if exact) matches the latest version
  pinned-old       - exists, exact pin is older than the latest
  range-ok         - range/caret pin, latest satisfies the operator
  unversioned      - declared without a usable version
  version-missing  - exact pin not found in the registry (hallucinated version)
  unknown          - package does not exist in the registry
  offline          - network failure, could not verify

Exit codes:
  0  every package verified clean (or none found)
  1  at least one package is unknown or has a missing version
     (or, with --strict, a pinned-old version)
  2  scan found no dependency manifests

The script is polite: one registry request per package by default, a second
request only to confirm an exact pin, and a --sleep delay between packages.
"""

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

REGISTRY_TIMEOUT = 15
USER_AGENT = "dep-check/0.1.0 (zcode agent)"


# ---------- discovery ----------

def find_manifests(root):
    """Return a list of (path, kind) for dependency manifests under root."""
    root = os.path.abspath(root)
    if os.path.isfile(root):
        return detect_kind(root)
    results = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames
                       if d not in {".git", "node_modules", "__pycache__",
                                    ".venv", "venv", "dist", "build"}]
        for fn in filenames:
            if fn in ("package.json", "requirements.txt", "pyproject.toml"):
                results.extend(detect_kind(os.path.join(dirpath, fn)))
    return results


def detect_kind(path):
    base = os.path.basename(path)
    if base == "package.json":
        return [(path, "npm")]
    if base in ("requirements.txt", "pyproject.toml"):
        return [(path, "python")]
    return []


def read_text(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    except OSError:
        return None


def parse_pyproject(text):
    """Best-effort extractor for [project] dependencies in pyproject.toml.

    Not a full TOML parser: it finds the first `dependencies = [...]`
    array and parses each quoted string like a requirements line.
    """
    m = re.search(r"dependencies\s*=\s*\[(.*?)\]", text, re.DOTALL)
    if not m:
        return []
    out = []
    for chunk in re.findall(r"[\"\']([^\"\']+)[\"\']", m.group(1)):
        pm = re.match(r"^\s*([A-Za-z0-9._-]+)(\s*\[.*?\])?"
                      r"(\s*(==|>=|~=|<=|>|<|!=)\s*[\w.*+-]+)?\s*$", chunk)
        if not pm:
            continue
        out.append((pm.group(1), pm.group(3) or ""))
    return out


REQ_LINE = re.compile(
    r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)(\s*\[.*?\])?"
    r"(\s*(==|>=|~=|<=|>|<|!=)\s*[\w.*+-]+)?\s*$")


def parse_manifests(paths):
    """Return a list of dicts: {name, declared, source, registry}."""
    deps, seen = [], set()
    for path, kind in paths:
        src = os.path.basename(path)
        if kind == "npm":
            data = None
            text = read_text(path)
            if text:
                try:
                    data = json.loads(text)
                except json.JSONDecodeError:
                    data = None
            if not data:
                continue
            for section in ("dependencies", "devDependencies",
                            "optionalDependencies", "peerDependencies"):
                for name, ver in (data.get(section) or {}).items():
                    key = ("npm", name.lower())
                    if key in seen:
                        continue
                    seen.add(key)
                    deps.append({"name": name, "declared": str(ver),
                                 "source": src, "registry": "npm"})
        else:
            text = read_text(path)
            if text is None:
                continue
            if src == "pyproject.toml":
                for name, declared in parse_pyproject(text):
                    key = ("pypi", norm_pypi_name(name))
                    if key in seen:
                        continue
                    seen.add(key)
                    deps.append({"name": name, "declared": declared,
                                 "source": src, "registry": "pypi"})
            else:
                for line in text.splitlines():
                    line = line.strip()
                    if not line or line.startswith(("#", "-")):
                        continue
                    m = REQ_LINE.match(line)
                    if not m:
                        continue
                    name, declared = m.group(1), m.group(3) or ""
                    key = ("pypi", norm_pypi_name(name))
                    if key in seen:
                        continue
                    seen.add(key)
                    deps.append({"name": name, "declared": declared,
                                 "source": src, "registry": "pypi"})
    return deps


def norm_pypi_name(name):
    return re.sub(r"[-_.]+", "-", name).lower()


# ---------- registry ----------

def http_fetch(url):
    """One request. Return (status_code, body_bytes).

    status_code is None on network-level failure (no response at all);
    HTTP error codes come back as the code with body=empty.
    """
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=REGISTRY_TIMEOUT) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        try:
            body = e.read(2048)
        except Exception:
            body = b""
        return e.code, body
    except Exception:
        return None, b""


def check_registry(name, registry):
    """One request: return dict(latest=, deprecated=bool, missing=bool,
    offline=bool) for the package in its registry."""
    if registry == "npm":
        q = urllib.parse.quote(name, safe="")
        url = f"https://registry.npmjs.org/{q}/latest"
    else:
        url = f"https://pypi.org/pypi/{norm_pypi_name(name)}/json"
    code, body = http_fetch(url)
    if code is None:
        return {"latest": None, "deprecated": False,
                "missing": False, "offline": True}
    if code == 404:
        return {"latest": None, "deprecated": False,
                "missing": True, "offline": False}
    if code != 200:
        return {"latest": None, "deprecated": False,
                "missing": False, "offline": True}
    try:
        doc = json.loads(body.decode("utf-8"))
    except Exception:
        return {"latest": None, "deprecated": False,
                "missing": False, "offline": True}
    if registry == "npm":
        return {"latest": doc.get("version"),
                "deprecated": bool(doc.get("deprecated")),
                "missing": False, "offline": False}
    info = doc.get("info", {})
    return {"latest": info.get("version"),
            "deprecated": bool(info.get("deprecated_version") or
                               info.get("yanked")),
            "missing": False, "offline": False}


def version_exists(name, version, registry):
    """Second, polite request: does this exact version exist? True/False/None."""
    if not version:
        return None
    if registry == "npm":
        url = (f"https://registry.npmjs.org/"
               f"{urllib.parse.quote(name, safe='')}/"
               f"{urllib.parse.quote(version, safe='')}")
    else:
        url = (f"https://pypi.org/pypi/"
               f"{norm_pypi_name(name)}/{urllib.parse.quote(version, safe='')}/json")
    code, _ = http_fetch(url)
    if code is None:
        return None
    if code == 404:
        return False
    return code == 200


# ---------- version comparison ----------

def _ver_key(v):
    parts = [s for s in re.split(r"[.\-+]", str(v).strip()) if s]
    out = []
    for p in parts:
        out.append(int(p) if p.isdigit() else p)
    return out


def _ver_cmp(a, b):
    ka, kb = _ver_key(a), _ver_key(b)
    for i in range(max(len(ka), len(kb))):
        x = ka[i] if i < len(ka) else 0
        y = kb[i] if i < len(kb) else 0
        if type(x) is type(y):
            if x != y:
                return -1 if x < y else 1
        else:
            # prerelease tags: "1.0.0-rc.1" < "1.0.0"
            if isinstance(x, str):
                return -1
            return 1
    return 0


def evaluate(declared, latest):
    """Return status: unversioned | range-ok | ok | pinned-old | unknown-pin.

    `unknown-pin` means the exact pin does not match the latest and needs a
    version-exists check to be confirmed.
    """
    d = declared.strip()
    if not d or d in ("*", "latest"):
        return "unversioned"
    if d.startswith("=="):
        pin = d[2:].strip()
        return "ok" if pin == latest else "unknown-pin"
    if d.startswith("~="):
        base = d[2:].strip()
        # ~= major.minor: latest must keep the same major.minor
        bm, am = _ver_key(base), _ver_key(latest)
        same = bm[:2] and am[:2] and bm[0] == am[0] and \
            (len(bm) < 2 or (len(am) >= 2 and bm[1] == am[1]))
        return "ok" if same else "pinned-old"
    if d.startswith("^"):
        base = d[1:].strip()
        bm = _ver_key(base)
        am = _ver_key(latest)
        ok = am and am[0] == bm[0] and _ver_cmp(latest, base) >= 0
        return "ok" if ok else "pinned-old"
    if d.startswith(">="):
        return "ok" if _ver_cmp(latest, d[2:].strip()) >= 0 else "pinned-old"
    if d.startswith("<="):
        return "ok" if _ver_cmp(latest, d[2:].strip()) <= 0 else "pinned-old"
    if d.startswith(">") or d.startswith("<") or d.startswith("!="):
        return "range-ok"
    if re.fullmatch(r"[\w.*+-]+", d):
        # bare version in a manifest means an exact pin
        return "ok" if d == latest else "unknown-pin"
    return "range-ok"


def verify(dep, sleep):
    name, reg, declared = dep["name"], dep["registry"], dep.get("declared", "")
    info = check_registry(name, reg)
    r = {"name": name, "registry": reg, "declared": declared or "-",
         "latest": info["latest"] or "-", "deprecated": info["deprecated"]}
    if info["offline"]:
        r["status"] = "offline"
        return r
    if info["missing"]:
        r["status"] = "unknown"
        return r
    latest = info["latest"] or ""
    status = evaluate(declared, latest)
    if status == "unknown-pin" and sleep is not None:
        time.sleep(sleep)
        exists = version_exists(name, declared.lstrip("=").strip(), reg)
        if exists is False:
            r["status"] = "version-missing"
            return r
        r["status"] = "pinned-old"
    else:
        r["status"] = status
    return r


# ---------- main ----------

def main():
    ap = argparse.ArgumentParser(
        description="Verify project dependencies against npm/pypi registries.")
    ap.add_argument("path", nargs="?", default=".",
                    help="project directory or single manifest file (default .)")
    ap.add_argument("--registry", choices=["npm", "pypi", "all"],
                    default="all", help="only check one registry (default all)")
    ap.add_argument("--json", action="store_true",
                    help="print results as JSON instead of a table")
    ap.add_argument("--strict", action="store_true",
                    help="also fail on pinned-old versions, not just "
                         "unknown/missing ones")
    ap.add_argument("--sleep", type=float, default=0.2,
                    help="politeness delay between registry requests (seconds)")
    args = ap.parse_args()

    manifests = find_manifests(args.path)
    if not manifests:
        print(f"No dependency manifests found under {os.path.abspath(args.path)}",
              file=sys.stderr)
        sys.exit(2)

    deps = parse_manifests(manifests)
    if args.registry != "all":
        want = "pypi" if args.registry == "pypi" else "npm"
        deps = [d for d in deps if d["registry"] == want]
    if not deps:
        print("No matching dependencies found for the selected registry.",
              file=sys.stderr)
        sys.exit(2)

    print(f"Checking {len(deps)} dependency entry/entries from "
          f"{len({m for m in manifests})} manifest(s)...\n", file=sys.stderr)
    results = []
    for i, d in enumerate(deps):
        sleep = args.sleep if args.sleep > 0 else None
        r = verify(d, sleep)
        results.append(r)
        extra = " [deprecated]" if r.get("deprecated") else ""
        print(f"  {r['name']:<28} {r['registry']:<4} "
              f"declared={r['declared']:<14} latest={str(r['latest']):<10} "
              f"{r['status']}{extra}", file=sys.stderr)
        if i < len(deps) - 1 and sleep:
            time.sleep(sleep)

    if args.json:
        print(json.dumps(results, indent=2))
    else:
        print()
        print(f"{'package':<28} {'reg':<4} {'declared':<14} {'latest':<10} status")
        print("-" * 78)
        for r in results:
            extra = " [deprecated]" if r.get("deprecated") else ""
            print(f"{r['name']:<28} {r['registry']:<4} {r['declared']:<14} "
                  f"{str(r['latest']):<10} {r['status']}{extra}")

    unknowns = [r for r in results if r["status"] == "unknown"]
    missing = [r for r in results if r["status"] == "version-missing"]
    old = [r for r in results if r["status"] == "pinned-old"]
    print()
    for group, label in ((unknowns, "packages that do not exist in their "
                                    "registry (hallucinated name)"),
                         (missing, "exact pins with no such version "
                                    "(hallucinated version)"),
                         (old, "pins older than the latest release")):
        if group:
            verb = "GATE FAIL:" if not (label.startswith("pins")) else "DRIFTED:"
            print(f"{verb} {len(group)} {label}: "
                  f"{', '.join(r['name'] for r in group)}", file=sys.stderr)
    fail = bool(unknowns) or bool(missing) or (args.strict and bool(old))
    sys.exit(1 if fail else 0)


if __name__ == "__main__":
    main()
