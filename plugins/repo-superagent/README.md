# Repo Superagent

A team-oriented GitHub superagent for ZCode: teammates ask in issues and PR comments, allowlisted requests become tracked work items, and a human ships.

> **Attribution**: philosophy and shape from
> [deepseek-ai/dsh-superagent-prototype](https://github.com/deepseek-ai/dsh-superagent-prototype)
> (MIT): "Take as little human attention as possible, and give as much value
> as possible." The act-only-when-asked rule, the isolated work item, and the
> speak-only-when-a-person-must-act discipline come from there. Remote-access
> ergonomics (saved profiles, token layers) borrow from AntiGem server mode.
> This plugin is an independent Python 3 stdlib implementation; no code is
> copied from either project.

## Why

Agents that answer every comment drown the team. dsh-superagent's answer:
listen to GitHub, act only when an allowed person says the trigger phrase,
work in an isolated session, deliver one result, stay quiet. This plugin
ports that to ZCode as a local CLI with a JSONL ledger and git worktrees,
and keeps the default posture safe: nothing touches GitHub without explicit
flags.

## How it works

| Piece | What it does |
|-------|--------------|
| Config | `~/.zcode/repo-superagent/config.json` (0600): repos, allowlist of GitHub logins, trigger (default `@superagent`), max concurrent items (default 2), dry_run (default true) |
| Ledger | `~/.zcode/repo-superagent/items.jsonl`: requested, planning, working, needs_human, shipping, done, failed, ignored, dry_run |
| Cursor | `state.json`: per-repo "last seen" for issues and comments; `poll` only processes what is new |
| Worktree | `work/<item>` on branch `superagent/<item>`, with a checkpoint snapshot when the checkpoints plugin is installed |
| Brief | `superagent-brief.md` in the worktree: issue title + body, last 5 comments |
| Exec | operator-supplied command only (`zcode -p "..."`, `claude -p "..."`); the script itself runs no LLM |

Flow: `init` (allowlist first) -> `poll` (filter: trigger AND allowlist, else ignored) -> `work <id>` (worktree + brief, state planning or needs_human) -> `work <id> --exec CMD` (run the tool, detect commits) -> human runs the printed `git push` / `gh pr create`, or `--ship` runs them when `dry_run` is false -> `resolve`.

## Install

Option A, self-installable marketplace:

1. This folder is already under `~/.zcode/workspace/default/plugins/repo-superagent`.
2. Plugin Marketplace, Add, Add Plugin Marketplace, paste that folder path, Install.

Option B, manual: copy the folder into your ZCode `plugins/` directory.

## Try it

```bash
cd ~/.zcode/workspace/default/plugins/repo-superagent/skills/repo-superagent
python3 scripts/superagent.py init --repo acme/api --user roman
python3 scripts/superagent.py filter --text "@superagent fix the flaky test" --user roman
python3 scripts/superagent.py poll
python3 scripts/superagent.py list
```

Expected: a 0600 config, a JSON verdict from the filter (valid: true for
allowlisted authors with the trigger, false with reasons otherwise), then a
poll that creates work items only for valid, new requests.

## Requirements

- Python 3 (stdlib only)
- `git` on PATH; worktrees need a real repo
- GitHub access: `gh auth login`, or a token file via `github_token_path` in config
- Optional: the `checkpoints` plugin for pre-work snapshots

## Limits

- No Feishu, no webhook, no daemon. Poll is manual or via cron.
- Default is `dry_run: true` and local-only. The script will not post to
  GitHub unless `--comment` is passed AND `dry_run` is false, and will not
  push or open PRs unless `--ship` is passed AND `dry_run` is false.
- It never runs an LLM by itself. Execution is whatever command the operator
  passes to `--exec`.
- Proactive rules are dry-run only: recorded, never posted.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT. See LICENSE.
