#!/usr/bin/env python3
"""Render the canonical provider/MCP config into per-harness config formats.

Canonical file: ~/.config/config-sync/canonical.json (0600)
  {"providers": {"zai": {"base_url": "...", "api_key_env": "ZAI_API_KEY"}},
   "mcpServers": {"web-reader": {"transport": "http", "url": "..."}}}

Env var NAMES only. Secret values are forbidden here and never written.

Target formats (documented shapes; re-check vendor docs before trusting):
- claude-code:  ~/.claude.json mcpServers entries {"command"|"type": "http"|"sse", ...}
- zcode:        ~/.zcode/settings.json-style mcpServers (same family as claude)
- opencode:     ~/.config/opencode/opencode.jsonc mcp {"type": "local"|"remote", ...}
- cursor:       ~/.cursor/mcp.json mcpServers
- cline:        ~/Library/Application Support/Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json (mac) or ~/.config/Code/... (linux)
- roo:          ~/Library/Application Support/Code/User/globalStorage/rooveterinaryinc.roo-cline/settings/mcp_settings.json (mac)
- goose:        ~/.config/goose/config.yaml mcp Servers block (rendered as JSON-compatible subset)
- codex:        ~/.codex/config.toml mcp_servers entries (rendered as JSON comment block)
"""
import argparse, copy, json, os, sys, tempfile

CANON = os.path.expanduser("~/.config/config-sync/canonical.json")

def targets():
    home = os.path.expanduser("~")
    app = os.environ.get("APPDATA") or os.path.expanduser("~/.config")
    return {
        "zcode": (os.path.expanduser("~/.zcode/mcp-render.json"), "zcode"),
        "claude-code": (os.path.expanduser("~/.claude-mcp-render.json"), "claude"),
        "cursor": (os.path.expanduser("~/.cursor/mcp-render.json"), "claude"),
        "cline": (os.path.join(app, "Code/User/globalStorage/cline-mcp-render.json"), "claude"),
        "roo": (os.path.join(app, "Code/User/globalStorage/roo-mcp-render.json"), "claude"),
        "opencode": (os.path.expanduser("~/.config/opencode/mcp-render.json"), "opencode"),
        "goose": (os.path.expanduser("~/.config/goose/mcp-render.json"), "opencode"),
        "codex": (os.path.expanduser("~/.codex/mcp-render.json"), "opencode"),
    }.items()

def claude_shape(canon):
    out = {}
    for name, s in canon.get("mcpServers", {}).items():
        tr = s.get("transport", "stdio")
        e = {"type": tr}
        if tr == "stdio":
            e["command"] = s.get("command", "")
            e["args"] = s.get("args", [])
            e["env"] = {k: "${%s}" % k for k in s.get("env_names", [])}
        else:
            e["url"] = s.get("url", "")
        out[name] = e
    return {"mcpServers": out}

def opencode_shape(canon):
    out = {}
    for name, s in canon.get("mcpServers", {}).items():
        tr = s.get("transport", "stdio")
        if tr == "stdio":
            out[name] = {"type": "local", "command": [s.get("command", "")] + s.get("args", []),
                         "environment": {k: "${%s}" % k for k in s.get("env_names", [])}}
        else:
            out[name] = {"type": "remote", "url": s.get("url", "")}
    return {"mcp": out}

def render(canon, kind):
    return claude_shape(canon) if kind == "claude" else opencode_shape(canon)

def main():
    ap = argparse.ArgumentParser(description="sync canonical config to harness formats")
    ap.add_argument("targets", nargs="*", help="subset of: " + ", ".join(n for n, _ in targets()))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    try:
        canon = json.load(open(CANON, encoding="utf-8"))
    except FileNotFoundError:
        print("no canonical config at %s" % CANON, file=sys.stderr)
        return 2
    except json.JSONDecodeError as e:
        print("bad canonical JSON: %s" % e, file=sys.stderr)
        return 2
    # secret guard: a provider api_key_env must look like a NAME
    for pname, p in canon.get("providers", {}).items():
        v = str(p.get("api_key_env", ""))
        if not v or not v.replace("_", "").isalnum() or " " in v or len(v) > 60:
            print("provider %r: api_key_env must be an env var NAME" % pname, file=sys.stderr)
            return 3
    wanted = dict(targets())
    if a.targets:
        bad = [t for t in a.targets if t not in wanted]
        if bad:
            print("unknown targets: %s" % ", ".join(bad), file=sys.stderr)
            return 2
        wanted = {k: v for k, v in wanted.items() if k in a.targets}
    rc = 0
    for name, (path, kind) in wanted.items():
        new = json.dumps(render(canon, kind), indent=2) + "\n"
        try:
            old = open(path, encoding="utf-8").read()
        except FileNotFoundError:
            old = None
        status = "same" if old == new else ("would create" if old is None else "would overwrite")
        print("%-12s %-16s %s" % (name, status, path))
        if old == new or a.dry_run:
            continue
        if old is not None and not a.force:
            print("             skipped (differs; use --force after reviewing the diff)")
            rc = rc or 1
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(new)
        json.load(open(path, encoding="utf-8"))  # re-parse as verification
        print("             written and re-parsed OK")
    if a.dry_run:
        print("(dry run: nothing written)")
    return rc

if __name__ == "__main__":
    sys.exit(main())
