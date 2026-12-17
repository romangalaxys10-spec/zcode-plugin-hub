# Roast My App

Scores a live web app 1-5 across six dimensions and tells you, in public-thread
voice, what actually failed.

## Why

Launch threads get fake compliments and vague "consider improving the UX".
You want the roast: the specific element, the specific score, and the fix that
moves it. This plugin forces the agent to look at the app cold (screenshots
and headers, not your source code), score it on six dimensions, probe
security headers with a script, and hand you something shareable.

## How it works

1. Capture: open the URL with a browser tool (or you supply screenshots), plus
   `scripts/header_probe.py` for headers and page metadata.
2. Score: 6 dimensions, each 1-5 with a one-line justification that names the
   concrete evidence.
3. Verdict: total /30, the 3 fixes that would raise it most, blunt voice,
   no generic advice.
4. Scorecard: a fenced markdown block you can paste to Reddit or X.

| Step | Input | Output |
|---|---|---|
| Capture | URL or screenshots | first-impression notes, probe JSON |
| Score | notes + probe | 6 x N/5 with justifications |
| Verdict | scores | total, top-3 fixes |
| Scorecard | verdict | shareable markdown |

## Install

**Option A: self-installable marketplace** (recommended)

1. Download or clone this repo anywhere.
2. In ZCode: Plugin Marketplace -> Add -> Add Plugin Marketplace.
3. Paste the folder path.
4. Install `roast-my-app`.

**Option B: manual copy**

Copy this directory into your workspace `plugins/` folder
(Example: `~/.zcode/workspace/default/plugins/roast-my-app/`) and restart
ZCode.

## Try it

```
/roast-my-app https://your-app.example.com
```

Expected result: a `SCORE: N/30` verdict, a numbered list of the worst
dimensions, top-3 fixes, and a `SCORECARD` block at the end.

## Requirements

- Python 3 (stdlib only) for `header_probe.py`.
- Network access to the target URL.
- Optional: a browser tool (Playwright, chrome-devtools, or browser-use) for
  capture. Without one, the skill falls back to your screenshots.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT
