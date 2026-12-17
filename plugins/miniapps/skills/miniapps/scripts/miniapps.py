#!/usr/bin/env python3
"""miniapps: scaffold, validate and package AntiGem mini apps.

Stdlib only. Python 3.8+.

Commands:
  scaffold  Write a minimal valid AntiGem app (manifest.json + offline index.html)
  validate  Check manifest.json, id and entry; print JSON {ok, errors[]}
  pack      Zip the app folder into an unsigned .agapp (sign with agapp.mjs)
  docs      Print where the AntiGem mini app docs live
"""
import argparse
import json
import re
import sys
import zipfile
from pathlib import Path

ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
DOCS_DIR = Path("/Users/d/Documents/Projects/antigem/mini_app_docs")
DOCS_URL = "https://github.com/SantoshKurmi/antigem/tree/main/mini_app_docs"
EXCLUDE_NAMES = {"node_modules", ".git", "META-INF"}
EXCLUDE_SUFFIXES = {".tmp", ".swp"}


def base_manifest(app_id, name):
    return {
        "manifest_version": 1,
        "id": app_id,
        "name": name,
        "version": "1.0.0",
        "entry": "index.html",
        "theme_color": "#2E7D32",
    }


def html_blank(name):
    return """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>{name}</title>
  <style>
    * {{ box-sizing: border-box; }}
    html, body {{ margin: 0; height: 100%; }}
    body {{
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--ag-app-color, #f5f5f5);
      color: var(--ag-on-surface, #1c1c1c);
      display: flex;
      align-items: center;
      justify-content: center;
    }}
    .card {{
      padding: 24px;
      border-radius: 16px;
      text-align: center;
      background: var(--ag-surface, #fff);
    }}
    h1 {{ margin: 0 0 8px; font-size: 22px; }}
    p {{ margin: 0; opacity: 0.7; }}
  </style>
</head>
<body>
  <div class="card">
    <h1>{name}</h1>
    <p>Blank AntiGem app. No network, no permissions.</p>
  </div>
</body>
</html>
"""


def html_tally(name):
    return """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>{name}</title>
  <style>
    * {{ box-sizing: border-box; }}
    html, body {{ margin: 0; height: 100%; }}
    body {{
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--ag-app-color, #f5f5f5);
      color: var(--ag-on-surface, #1c1c1c);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 24px;
    }}
    .count {{
      font-size: 72px;
      font-weight: 700;
      line-height: 1;
    }}
    button {{
      font-size: 18px;
      padding: 12px 32px;
      border: none;
      border-radius: 24px;
      background: var(--ag-primary, #2E7D32);
      color: #fff;
      cursor: pointer;
    }}
    .reset {{
      background: transparent;
      color: var(--ag-on-surface, #1c1c1c);
      opacity: 0.6;
      font-size: 14px;
      padding: 8px;
    }}
  </style>
</head>
<body>
  <div class="count" id="count">0</div>
  <button id="add">+1</button>
  <button class="reset" id="reset">Reset</button>
  <script>
    // localStorage is kept in AntiGem's own SQLite, so it survives restarts.
    var KEY = 'tally.count';
    var countEl = document.getElementById('count');

    function load() {
      var raw = localStorage.getItem(KEY);
      var n = raw === null ? 0 : parseInt(raw, 10);
      return isNaN(n) ? 0 : n;
    }
    function save(n) {
      localStorage.setItem(KEY, String(n));
    }
    function render() {
      countEl.textContent = String(load());
    }
    document.getElementById('add').addEventListener('click', function () {
      save(load() + 1);
      render();
    });
    document.getElementById('reset').addEventListener('click', function () {
      save(0);
      render();
    });
    render();
  </script>
</body>
</html>
"""


def html_notes(name):
    return """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>{name}</title>
  <style>
    * {{ box-sizing: border-box; }}
    html, body {{ margin: 0; height: 100%; }}
    body {{
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--ag-app-color, #f5f5f5);
      color: var(--ag-on-surface, #1c1c1c);
      display: flex;
      flex-direction: column;
    }}
    header {{ padding: 16px; font-weight: 700; font-size: 20px; }}
    main {{ flex: 1; overflow-y: auto; padding: 0 16px; }}
    .note {{
      background: var(--ag-surface, #fff);
      border-radius: 12px;
      padding: 12px;
      margin-bottom: 10px;
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }}
    .note .text {{ flex: 1; white-space: pre-wrap; word-break: break-word; }}
    .note time {{ font-size: 12px; opacity: 0.6; flex-shrink: 0; }}
    .note button {{ border: none; background: transparent; color: #c0392b;
      font-size: 18px; cursor: pointer; flex-shrink: 0; }}
    form {{ padding: 12px 16px; display: flex; gap: 8px; }}
    input {{
      flex: 1; padding: 10px 14px; border-radius: 20px; border: 1px solid #999;
      background: var(--ag-surface, #fff); color: inherit; font-size: 16px;
    }}
    button.add {{
      border: none; border-radius: 20px; padding: 10px 20px; font-size: 16px;
      background: var(--ag-primary, #2E7D32); color: #fff; cursor: pointer;
    }}
  </style>
</head>
<body>
  <header>{name}</header>
  <main id="list"></main>
  <form id="form">
    <input id="text" autocomplete="off" maxlength="500" placeholder="New note">
    <button class="add" type="submit">Add</button>
  </form>
  <script>
    // localStorage is kept in AntiGem's own SQLite, so it survives restarts.
    var KEY = 'notes.items';
    var list = document.getElementById('list');
    var form = document.getElementById('form');
    var input = document.getElementById('text');

    function load() {
      var raw = localStorage.getItem(KEY);
      var arr = raw === null ? [] : JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    }
    function save(arr) {
      localStorage.setItem(KEY, JSON.stringify(arr));
    }
    function render() {
      list.innerHTML = '';
      load().forEach(function (n) {
        var row = document.createElement('div');
        row.className = 'note';
        var text = document.createElement('div');
        text.className = 'text';
        text.textContent = n.text;
        var time = document.createElement('time');
        time.textContent = new Date(n.at).toLocaleString();
        var del = document.createElement('button');
        del.textContent = 'x';
        del.setAttribute('aria-label', 'Delete note');
        del.addEventListener('click', function () {
          save(load().filter(function (o) { return o.id !== n.id; }));
          render();
        });
        row.appendChild(text);
        row.appendChild(time);
        row.appendChild(del);
        list.appendChild(row);
      });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var text = input.value.trim();
      if (!text) return;
      var arr = load();
      arr.unshift({ id: Date.now(), text: text, at: new Date().toISOString() });
      save(arr);
      input.value = '';
      render();
    });
    render();
  </script>
</body>
</html>
"""


def cmd_scaffold(args):
    out = Path(args.out).expanduser()
    app_id = args.id.strip()
    if not ID_RE.fullmatch(app_id):
        print("error: id must match " + ID_RE.pattern, file=sys.stderr)
        return 1
    if out.exists() and any(out.iterdir()):
        print("error: " + str(out) + " exists and is not empty", file=sys.stderr)
        return 1
    out.mkdir(parents=True, exist_ok=True)

    manifest = base_manifest(app_id, args.name)
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    if args.template == "tally":
        html = html_tally(args.name)
    elif args.template == "notes":
        html = html_notes(args.name)
    else:
        html = html_blank(args.name)
    (out / "index.html").write_text(html, encoding="utf-8")

    print("scaffolded " + str(out))
    print("files: manifest.json, index.html")
    print("icon omitted on purpose: AntiGem draws a letter tile from the name")
    print("next: copy the folder to ~/mini-apps/<folder> on the phone, "
          "then run: " + sys.argv[0] + " validate --dir " + str(out))
    return 0


def cmd_validate(args):
    app_dir = Path(args.dir).expanduser()
    errors = []
    manifest_path = app_dir / "manifest.json"
    manifest = None
    if not manifest_path.is_file():
        errors.append("manifest.json is missing in " + str(app_dir))
    else:
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            errors.append("manifest.json is not valid JSON: " + str(e))
        else:
            if not isinstance(manifest, dict):
                errors.append("manifest.json must be a JSON object")
                manifest = None

    if manifest is not None:
        app_id = manifest.get("id")
        if not isinstance(app_id, str) or not ID_RE.fullmatch(app_id.strip()):
            errors.append('manifest "id" is missing or does not match '
                          + ID_RE.pattern)
        entry = manifest.get("entry", "index.html")
        entry = str(entry).lstrip("/")
        if not (app_dir / entry).is_file():
            errors.append("entry file " + entry + " does not exist")

    ok = not errors
    print(json.dumps({"ok": ok, "errors": errors}, indent=2))
    return 0 if ok else 1


def cmd_pack(args):
    app_dir = Path(args.dir).expanduser()
    manifest = app_dir / "manifest.json"
    if not manifest.is_file():
        print("error: " + str(manifest) + " is missing; nothing to pack", file=sys.stderr)
        return 1
    out = Path(args.out).expanduser()
    if out.parent.name:
        out.parent.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(app_dir.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(app_dir).as_posix()
            parts = rel.split("/")
            if any(p in EXCLUDE_NAMES for p in parts[:-1]):
                continue
            if parts[0].startswith(".") or parts[0].startswith("*~") or parts[0].endswith("~"):
                continue
            if any(parts[-1].endswith(s) for s in EXCLUDE_SUFFIXES):
                continue
            zf.write(path, rel)
    size = out.stat().st_size
    print("packed " + str(out) + " (" + str(size) + " bytes)")
    print("WARNING: this .agapp is unsigned. AntiGem only installs signed packages.")
    print("Sign it with agapp.mjs from the AntiGem repo (needs Node 18+):")
    print("  node agapp.mjs keygen --developer \"You\" --out dev.agkey")
    print("  node agapp.mjs sign <app-folder> --key dev.agkey --out " + out.name)
    print("Docs: " + DOCS_URL)
    return 0


def cmd_docs(_args):
    if DOCS_DIR.is_dir():
        print(str(DOCS_DIR))
        print("(local copy of the AntiGem mini app docs)")
    else:
        print(DOCS_URL)
        print("(local docs not found at " + str(DOCS_DIR) + ")")
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="miniapps",
        description="Scaffold, validate and package AntiGem mini apps.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("scaffold", help="write a minimal valid app folder")
    p.add_argument("--out", required=True, help="output directory for the app")
    p.add_argument("--id", required=True, help="reverse-domain id, e.g. com.example.thing")
    p.add_argument("--name", required=True, help="display name")
    p.add_argument("--template", choices=["blank", "tally", "notes"], default="blank")
    p.set_defaults(func=cmd_scaffold)

    p = sub.add_parser("validate", help="check manifest, id and entry")
    p.add_argument("--dir", required=True, help="app folder")
    p.set_defaults(func=cmd_validate)

    p = sub.add_parser("pack", help="zip the folder into an unsigned .agapp")
    p.add_argument("--dir", required=True, help="app folder")
    p.add_argument("--out", required=True, help="output .agapp path")
    p.set_defaults(func=cmd_pack)

    p = sub.add_parser("docs", help="print where the docs live")
    p.set_defaults(func=cmd_docs)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
