# Task to Skill

Turns the task you just finished into a reusable ZCode skill, so the next time you can run it in minutes.

## Why

You do a nontrivial task: a migration, a publish pipeline, a fix with three dead ends. Weeks later it comes up again and you rebuild the procedure from scratch, hitting the same gotchas. Task to Skill captures what actually worked, in the exact order that worked, into a SKILL.md under `~/.zcode/skills` while the session is still fresh, with a verification pass that refuses to record steps that never ran.

## How it works

| Step | What happens |
|------|--------------|
| Offer | After a nontrivial task completes, one-line offer to capture. Never auto-runs. |
| Capture | Goal, final working procedure (exact commands in order), dead ends and their fixes, the parameters that vary next time |
| Scaffold | `python3 scripts/scaffold_skill.py --name ... --goal ... --params ...` writes the SKILL.md skeleton with valid frontmatter; refuses to overwrite without `--force`; prints the path |
| Verify | Every procedure command is traced back to a successful run this session; every referenced path is checked to exist |
| Report | Where it was saved, how to invoke it, the one gotcha most likely to bite next time |

## Install

Option A, self-installable marketplace:

1. Download or clone this repo to a folder.
2. In ZCode: Plugin Marketplace, Add, Add Plugin Marketplace, paste that folder path.
3. Install Task to Skill.

Option B, manual:

Copy the `task-to-skill/` folder into your workspace `plugins/` directory.

## Try it

```
/task-to-skill git-story
```

Expected: the skill checks the session for what actually ran, offers to capture, and on approval writes `~/.zcode/skills/git-story/SKILL.md` with frontmatter, Goal, Procedure, Gotchas and Parameters, then reports the path and how to invoke it.

## Requirements

Python 3 (stdlib only). macOS, Linux, Windows.

## Honest limits

The captured skill is only as good as this session: commands are proven against what ran here, not tested in a clean session, and machine-specific paths are listed as Parameters rather than assumed portable.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT.
