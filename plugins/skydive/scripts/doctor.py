#!/usr/bin/env python3
"""Skydive doctor: node, checkout, MCP handshake, tesseract, macOS permissions."""
import json, os, pathlib, shutil, subprocess, sys

HOME = pathlib.Path.home()
CANDIDATES = [
    os.environ.get("SKYDIVE_HOME"),
    HOME / ".zcode/skydive/open-skydive",
    HOME / ".zcode/workspace/default/open-skydive",
]
ROOT = next((pathlib.Path(c) for c in CANDIDATES if c and (pathlib.Path(c) / "desktop/mcp.mjs").exists()), None)

def sh(cmd, timeout=15):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return r.returncode, r.stdout.strip(), r.stderr.strip()
    except Exception as e:
        return 127, "", str(e)

def main():
    rows = []
    nv, nout, _ = sh(["node", "-v"])
    ok_node = nv == 0
    rows.append(("node", nout or "not found", ok_node and nout >= "v22.12", "Open Skydive needs Node >= 22.12"))

    rows.append(("checkout", str(ROOT) if ROOT else "not found", bool(ROOT),
                 "ok" if ROOT else "desktop/mcp.mjs missing; run /skydive-setup or set SKYDIVE_HOME"))

    if ROOT:
        rc, out, err = sh(["node", str(ROOT / "desktop/mcp.mjs")], timeout=1)
        # handshake via short python probe
        probe = subprocess.run([sys.executable, "-c", r'''
import subprocess, json, sys
p = subprocess.Popen(["node", sys.argv[1]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
def rpc(i, method, params):
    p.stdin.write(json.dumps({"jsonrpc":"2.0","id":i,"method":method,"params":params})+"\n"); p.stdin.flush()
    return json.loads(p.stdout.readline())
rpc(1, "initialize", {"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"doctor","version":"0.1"}})
d = rpc(2, "tools/list", {})
print(",".join(t["name"] for t in d.get("result",{}).get("tools",[])))
p.kill()
''', str(ROOT / "desktop/mcp.mjs")], capture_output=True, text=True, timeout=20)
        tools = (probe.stdout or "").strip()
        rows.append(("mcp tools", tools or probe.stderr[:80] or "none", "skydive_observe" in tools, "expected 6 skydive_* tools"))
    else:
        rows.append(("mcp tools", "skipped", False, "no checkout"))

    tc, tout, _ = sh(["tesseract", "--list-langs"])
    rows.append(("tesseract", "installed" if tc == 0 else "not found", tc == 0,
                 "optional: quoted-label clicks and OCR mode (brew install tesseract)"))

    if sys.platform == "darwin":
        rc, out, err = sh(["osascript", "-e", 'tell application "System Events" to get name of first process'])
        rows.append(("macOS accessibility", "granted" if rc == 0 else "not granted", rc == 0,
                     "System Settings > Privacy & Security > Accessibility"))
        # screen recording: try a 1px screencapture to tmp
        cap = pathlib.Path("/tmp/skydive-doctor-capture.jpg")
        rc2, _, _ = sh(["screencapture", "-x", "-t", "jpg", str(cap)], timeout=8)
        rows.append(("macOS screen recording", "ok" if rc2 == 0 and cap.exists() and cap.stat().st_size > 1000 else "check",
                     rc2 == 0, "System Settings > Privacy & Security > Screen Recording; observe tool is the real test"))

    print("# Skydive doctor\n")
    ready = True
    for name, val, ok, note in rows:
        mark = "OK" if ok else "FIX"
        if not ok and name in ("node", "checkout", "mcp tools"):
            ready = False
        print("- %s: %s [%s] | %s" % (name, val, mark, note))
    print("\nREADY" if ready else "\nNOT READY")
    return 0 if ready else 1

if __name__ == "__main__":
    sys.exit(main())
