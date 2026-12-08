# Checkpoints

AntiGem-style shadow git checkpoints for ZCode: snapshot the working tree, list restore points, put files back.

> **Attribution**: inspired by AntiGem's project checkpoints
> ([SantoshKurmi/antigem](https://github.com/SantoshKurmi/antigem), GPLv3).
> This plugin is an independent Python implementation of the workflow, not a copy of AntiGem's Go code.

## Why

Agents rewrite files. The first attempt is not always the one you keep. AntiGem solved this with a hidden git repository per project that the phone app snapshots before each turn. This plugin ports that idea to ZCode: same excludes, same restore-with-preview, same rule that the project's own `.git` is not the backup.

## How it works

| Piece | What it does |
|-------|--------------|
| Store | `~/.zcode/checkpoints/<sha16-of-path>/git` |
| CLI | stdlib `scripts/checkpoints.py`: `snapshot`, `list`, `diff`, `restore`, `show`, `prune` |
| Skill | Snapshot before multi-file edits; restore only after a shown diff and an explicit yes |
| Command | `/checkpoints snapshot\|list\|diff <id>\|restore <id>` |

## Install

Option A, self-installable marketplace:

1. This folder is already under `~/.zcode/workspace/default/plugins/checkpoints`.
2. Plugin Marketplace, Add, Add Plugin Marketplace, paste that folder path, Install.

Option B, manual: copy the folder into your ZCode `plugins/` directory.

## Try it

```bash
/checkpoints snapshot --label before-refactor
/checkpoints list
/checkpoints restore a1b2c3d
```

Expected: a JSON line with the snapshot id, then a list, then a dry-run diff until you pass `--yes`.

## Requirements

- `git` on PATH
- Python 3 (stdlib only)

## Limits

- Restore overlays snapshot files; files created after the snapshot stay.
- Not a substitute for the project's own git history.
- No nested-repo recursion yet (AntiGem snapshots nested git repos separately).

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT. See LICENSE.
