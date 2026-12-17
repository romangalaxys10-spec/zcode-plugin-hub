#!/usr/bin/env python3
"""AX doctor: CLI, docker, local cluster, contexts."""
import os, pathlib, shutil, subprocess, sys

def sh(cmd, timeout=12):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.returncode, (r.stdout or r.stderr).strip()
    except Exception as e:
        return 127, str(e)[:90]

def main():
    rows = []
    axbin = shutil.which("ax") or str(pathlib.Path.home() / ".ax/bin/ax")
    rc, out = sh([axbin, "version"] if os.path.exists(axbin) else "ax version")
    ok_cli = rc == 0 and "v0." in out
    rows.append(("ax cli", out if ok_cli else (out or "not found"), ok_cli,
                 "installer from github.com/google/ax/releases (already on this Mac at ~/.ax/bin/ax)"))

    docker = shutil.which("docker")
    if docker:
        rc, out = sh([docker, "version", "--format", "{{.Server.Version}}"])
        ok_d = rc == 0
        dval = out if ok_d else "daemon not running"
    else:
        ok_d = False
        dval = "not found"
    rows.append(("docker", dval, ok_d,
                 "local cluster needs Docker / OrbStack / Colima (~4 CPU, 8 GB free)"))

    if os.path.exists(axbin):
        rc, out = sh([axbin, "local", "status"], timeout=20)
        running = rc == 0 and "Running" in out
        first = out.splitlines()[0] if out else ("exit %d" % rc)
        rows.append(("ax local", first, running,
                     "ax local start (requires docker)"))
        rc2, out2 = sh([axbin, "ctx"], timeout=15)
        ok_ctx = rc2 == 0
        rows.append(("contexts", (out2.splitlines()[0] if out2 else ("exit %d" % rc2)), ok_ctx, "ax ctx <name>"))
    else:
        rows.append(("ax local", "skipped", False, "no ax binary"))
        rows.append(("contexts", "skipped", False, "no ax binary"))

    print("# AX doctor\n")
    ready_cli = all(ok for name, _, ok, _ in rows if name == "ax cli")
    for name, val, ok, note in rows:
        print("- %s: %s [%s] | %s" % (name, val, "OK" if ok else "FIX", note))
    print("\nCLI READY" if ready_cli else "\nCLI NOT READY")
    print("LOCAL CLUSTER: " + ("available" if ok_d else "unavailable (no docker)"))
    return 0 if ready_cli else 1

if __name__ == "__main__":
    sys.exit(main())
