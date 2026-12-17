# Changelog

## 0.1.0 - 2026-12-03

- Initial release: pending queue of approvals, questions, stalled, failed, and review items at `~/.zcode/attention/inbox.jsonl` + `resolved.jsonl`, one JSON line each.
- `add`, `list` (pending only; `--all` includes the last resolved), `resolve --decision allow|deny|answer`, `pending-count`, `show`.
- Pending capped at 100; overflow trims oldest resolved lines first, never pending items.
- Skill rule: `add` then end the turn with the id; mirror `jarvis-tasks` needs-approval items with `--source jarvis-tasks --ref <task-id>`.
