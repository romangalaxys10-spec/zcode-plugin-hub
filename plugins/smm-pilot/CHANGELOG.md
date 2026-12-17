# Changelog

## 0.1.0 - 2026-10-29

- Initial release: one-time brand intake in `.smm/brand.json`, two-week
  calendar generation from themes and per-platform cadence, per-platform
  drafts (X thread, LinkedIn, Reddit, newsletter blurb) with source
  footers on every fact.
- Hard human gate: no automatic publishing; copy-paste output under
  `.smm/out/<date>/` with a manifest, or a configured CLI publisher that
  refuses to run without an in-session `--approved-by-human`.
- `.smm/posted.jsonl` ledger that `calendar_gen.py` reads to skip
  themes already posted.
- `calendar_gen.py`: stdlib calendar builder plus the gated publish mode,
  with distinct exit codes for refusal, missing binary, and bad input.
