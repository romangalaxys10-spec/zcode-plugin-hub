# SMM Pilot

Marketing content automation that stops at the clipboard, not at the post button.

## Why

You have a product, a release notes file, and four platforms, and writing
each post from scratch every week is the tax nobody budgets for. SMM Pilot
turns your recent project activity into a two-week calendar, drafts each
slot in your voice from a one-time brand profile, and hands you
copy-paste-ready files. Publishing stays yours: the plugin cannot post
anywhere on its own, and the only alternative path requires you to type a
confirmation in the session.

## How it works

1. BRAND: one intake, stored in `.smm/brand.json` (product, audience, tone, banned phrases, posts you like).
2. CALENDAR: `calendar_gen.py` builds a platform x date grid for 14 days from a themes list and per-week cadence, skipping themes already in `.smm/posted.jsonl`.
3. DRAFT: X thread, LinkedIn post, Reddit post, or newsletter blurb, each fact sourced, no invented metrics, no engagement bait.
4. GATE: drafts land in `.smm/out/<date>/` with a manifest; or a configured CLI publisher runs only after `--approved-by-human` is typed in the session.
5. LOOP: confirmed posts get a line in `.smm/posted.jsonl` so the next calendar does not repeat the theme.

## Install

Option A: self-installable marketplace

1. Download or clone this repo into a folder.
2. In ZCode, open Plugin Marketplace, then Add, then Add Plugin Marketplace.
3. Paste the folder path, wait for it to load, then Install `smm-pilot`.

Option B: manual copy

Copy the `smm-pilot` folder into your workspace `plugins/` directory,
then restart ZCode.

## Try it

```
/smm-pilot calendar
```

Expected: the skill distills themes from your git log and release notes,
writes `.smm/config.json`, runs `calendar_gen.py`, and prints a two-week
`platform x date` grid with themes placed and already-posted themes skipped.

## Requirements

Python 3 (stdlib only). A git history or changelog to mine themes from
(or the user's recent messages). Optional: platform CLIs like `toot` if
you want the non-paste publish path, declared in `.smm/config.json`.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT
