# Mini Apps

Build AntiGem mini apps on your Mac: a valid manifest, an offline HTML app, a check, and an `.agapp` zip you can sign.

> **Attribution**: the app format and SDK rules come from AntiGem
> ([SantoshKurmi/antigem](https://github.com/SantoshKurmi/antigem), GPLv3).
> This plugin is an independent Python scaffolder, not a copy of AntiGem's Android code.

## Why

AntiGem runs plain HTML/JS folders as phone apps, and most of the lifecycle is manual: exact `manifest.json` fields, no-CDN offline pages, fewest-permissions rules, then a signed package. Hand-writing that means reading four docs pages every time. This plugin gives you one script that produces a minimal valid app, validates it, and zips it into the `.agapp` format.

## How it works

| Piece | What it does |
|-------|--------------|
| Script | `skills/miniapps/scripts/miniapps.py` (Python 3, stdlib only): `scaffold`, `validate`, `pack`, `docs` |
| Templates | `blank`, `tally`, `notes`. Tally and notes are working localStorage apps, no network |
| Validate | manifest exists, `id` matches `^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$`, entry file exists |
| Pack | zips the folder into an unsigned `.agapp` (manifest at zip root, junk excluded) |

Signing is deliberately not in the script. `.agapp` packages are signed with the developer's EC P-256 key by `agapp.mjs` from the AntiGem repo (Node 18+). The key lives on the phone or in an encrypted `.agkey` file.

## Install

Option A, self-installable marketplace:

1. This folder is already under `~/.zcode/workspace/default/plugins/miniapps`.
2. Plugin Marketplace, Add, Add Plugin Marketplace, paste that folder path, Install.

Option B, manual: copy the folder into your ZCode `plugins/` directory.

## Try it

```bash
python3 ~/.zcode/workspace/default/plugins/miniapps/skills/miniapps/scripts/miniapps.py \
  scaffold --out ~/mini-app-work/tally --id com.example.tally --name Tally --template tally
python3 ~/.zcode/workspace/default/plugins/miniapps/skills/miniapps/scripts/miniapps.py \
  validate --dir ~/mini-app-work/tally
```

Expected: `manifest.json` and `index.html` in the folder, then `{"ok": true, "errors": []}`. Then sign and install on the phone with `agapp.mjs`.

## Requirements

- Python 3 (stdlib only)
- Node 18+ only for the signing step (the AntiGem repo tool, not this plugin)
- AntiGem with Developer mode on, on the phone

## Limits

- `pack` produces an unsigned package; AntiGem only installs signed ones.
- No phone file access. You move the folder to `~/mini-apps/<folder>` on the phone yourself.
- Docs are read from `/Users/d/Documents/Projects/antigem/mini_app_docs` when present, else the GitHub URL.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT. See LICENSE.
