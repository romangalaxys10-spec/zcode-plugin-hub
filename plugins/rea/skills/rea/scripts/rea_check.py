#!/usr/bin/env python3
"""REA readiness check: node version vs REA requirement, npx, native engines, pin."""
import json, os, re, shutil, subprocess, sys, urllib.request

PIN = "6.8.0"
NODE_MIN = (22, 23, 4)
NODE_OK_ALT = [(24, 22, 1), (26, 12, 1)]
ENGINES = ["hopper", "ghidra", "ida", "kuna", "ghidraRun", "Hopper"]

def version_tuple(s):
    m = re.match(r"v?(\d+)\.(\d+)\.(\d+)", s)
    return tuple(int(x) for x in m.groups()) if m else None

def node_version():
    for cmd in (["node", "-v"],):
        try:
            out = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
            return out.stdout.strip()
        except (OSError, subprocess.TimeoutExpired):
            return None
    return None

def satisfies(v):
    if not v:
        return False
    if v >= NODE_MIN and v[0] == 22:
        return True
    return any(v >= alt for alt in NODE_OK_ALT)

def engine_paths():
    found = []
    for e in ENGINES:
        p = shutil.which(e)
        if p:
            found.append("%s -> %s" % (e, p))
    # common install locations on macOS/Linux
    extra = [
        "/Applications/Hopper.app", "/Applications/Ghidra.app",
        os.path.expanduser("~/ghidra"), "C:\\Program Files\\Ghidra",
    ]
    for p in extra:
        if os.path.exists(p):
            found.append(p)
    return found

def npm_pin():
    try:
        with urllib.request.urlopen("https://registry.npmjs.org/rea-agents", timeout=15) as r:
            d = json.loads(r.read())
        return d.get("dist-tags", {}).get("latest")
    except Exception:
        return None

def main():
    rows = []
    nv = node_version()
    vt = version_tuple(nv) if nv else None
    rows.append(("node", nv or "not found", bool(satisfies(vt)),
                 "REA needs >= 22.23.4, >= 24.22.1, or >= 26.12.1" +
                 ("" if satisfies(vt) else " (found %s; upgrade Node)" % nv)))
    nx = shutil.which("npx")
    rows.append(("npx", nx or "not found", bool(nx), "required to run the pinned MCP server"))
    eng = engine_paths()
    rows.append(("native engines", ", ".join(eng[:3]) if eng else "none found",
                 True, "optional: needed only for native binary analysis"))
    latest = npm_pin()
    drift = "" if (not latest or latest == PIN) else " (upstream latest is %s; consider bumping the pin)" % latest
    rows.append(("rea-agents pin", PIN, True, "pinned for supply-chain safety" + drift))
    ok_all = all(r[2] for r in rows[:2])
    print("# REA readiness\n")
    for name, val, ok, note in rows:
        print("- %s: %s %s" % (name, val, "OK" if ok else "FIX") + (" | %s" % note if note else ""))
    if not eng:
        print("\nStatic JS/Electron, .NET, Go, GPU and website analysis work without a native engine.")
        print("Native binaries need Hopper, Ghidra, IDA or Kuna installed.")
    print("\nREADY" if ok_all else "\nNOT READY: fix the FIX rows above")
    return 0 if ok_all else 1

if __name__ == "__main__":
    sys.exit(main())
