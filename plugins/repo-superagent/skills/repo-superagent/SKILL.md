---
name: repo-superagent
description: Use when operating the repo-superagent: poll configured GitHub repos for @superagent requests from allowlisted teammates, turn valid requests into tracked work items in git worktrees, execute an operator-supplied local command against the item, and let a human ship. Default dry-run, local-only; it will not post to GitHub without --comment and a non-dry-run config.
---

# Repo Superagent

Team-oriented GitHub superagent. Philosophy (deepseek-ai/dsh-superagent-prototype):
take as little human attention as possible, give as much value as possible.
It acts only when an allowlisted person asks with the trigger phrase, and it
speaks only when a person must act or can use a result.

Script: `scripts/superagent.py`, Python 3 stdlib only. Config lives at
`~/.zcode/repo-superagent/config.json` (0600), items at
`~/.zcode/repo-superagent/items.jsonl`, poll cursors in `state.json`.

## When to use it

- The user says `@superagent` in an issue or PR comment of a watched repo.
- The user wants to check what a teammate asked for: poll, then work the items one at a time.
- The user wants to see what would have happened: `dryrun-list`.

## Workflow

1. **Configure the allowlist first. Never skip this.** The whole safety model
   is: only allowlisted authors, only the trigger phrase. Run
   `init --repo owner/name --user login` (repeatable) and read back the JSON.
   An empty allowlist means every request is `ignored`.

   ```bash
   python3 scripts/superagent.py init --repo acme/api --user roman --user ann
   python3 scripts/superagent.py config-path
   ```

2. **Poll.** One confirmation of what it will do, then silence.

   ```bash
   python3 scripts/superagent.py poll
   ```

   New valid requests become items in state `requested` (or `needs_human` if
   the brief is a question). Everything else is recorded as `ignored` with
   reasons; it is never replied to on GitHub. Proactive rules, if configured,
   are recorded dry-run only: the poll prints what would have happened and
   posts nothing.

3. **Review dry-run items before working.**

   ```bash
   python3 scripts/superagent.py list --state requested
   python3 scripts/superagent.py list --state needs_human
   python3 scripts/superagent.py show <id>
   ```

4. **Work items one at a time. Never mass-PR.** For each item:

   ```bash
   python3 scripts/superagent.py work <id>
   ```

   This snapshots the repo with the checkpoints plugin (if installed),
   creates `work/<id>` worktree on branch `superagent/<id>`, writes
   `superagent-brief.md` (issue title + body, plus the last 5 comments), and
   stops: prints the brief and worktree path, marks `planning`
   (`needs_human` if the brief is a question). No LLM runs at this point.

   Then execute a local command the operator supplies, e.g.
   `zcode -p "read superagent-brief.md, implement it, commit"` or
   `claude -p "..."`:

   ```bash
   python3 scripts/superagent.py work <id> --exec 'zcode -p "read superagent-brief.md and implement it, run tests, commit"'
   ```

   If the command produced commits, the output lists the exact
   `git push` / `gh pr create` commands. The item is `shipping` (or
   `dry_run` if `--ship` was passed while dry_run is on). Only
   `--ship` with `dry_run=false` runs those commands itself.

5. **Comment only on request.** `work <id> --exec "..." --ship --comment`
   posts one follow-up comment to the original issue/PR. Without `--comment`,
   or while `dry_run` is true, nothing reaches GitHub. This is the only
   outbound channel.

6. **Close the loop.**

   ```bash
   python3 scripts/superagent.py resolve <id> --ok --note "merged"
   ```

   One follow-up per item, total: done / needs decision / failed. No running
   commentary while working. When blocked, ask exactly one structured
   question.

## Filter test (no network)

```bash
python3 scripts/superagent.py filter --text "@superagent please fix X" --user roman
```

Prints the verdict: `valid` only when the trigger is present AND the user is
allowlisted. Use this to sanity-check config without touching GitHub.

## Honesty limits

- Manual or cron polling. No daemon, no webhook, no Feishu.
- Default `dry_run: true`; GitHub read via `gh` or a token path.
- No commits or PRs are created without an operator-supplied `--exec`;
  nothing is posted without `--comment` and `dry_run=false`.
- Worktrees live under the cloned repo at `~/.zcode/repo-superagent/repos/`;
  clean them with `git worktree remove` when an item is resolved.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.

## Generative UI form

Before any multi-model, multi-seat, or pipeline run, show the `gen-ui-form` skill: ListModels → `orchestra_form` (surface `swarm`) → AskUserQuestion → `orchestra_config`. Skip in `/fast` and on trivial one-file tasks. Missing tools: locked split in `~/.llm-orchestra/config.json`.
