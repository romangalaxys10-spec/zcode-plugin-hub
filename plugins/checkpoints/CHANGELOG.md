# Changelog

## 0.1.0 - 2026-12-03

- Initial release: shadow-git snapshot, list, diff, restore, prune. Ported from AntiGem's `agy_ide_bridge/pkg/checkpoint`.

## 0.1.0 — 2026-12-08 (apply-all)

- Honor exclude patterns (no `git add -A --force` over them)
- `prune --keep N` keeps the N newest snapshots
- Nesting check is separator-safe
