# Dep Pin

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

Dependency honesty gate for AI-written code: verifies every dependency the agent is about to use actually exists, at the version it claims.

## Why

Vibe coders keep hitting the same wall: the model guesses an npm or PyPI package name and version, half the guesses are wrong, and the errors surface much later as broken builds or vulnerable code. Dep Pin checks before the import lands.

## How it works

| Step | What happens |
|------|--------------|
| Scan | Reads package.json, requirements.txt and pyproject.toml |
| Verify | Queries registry.npmjs.org and pypi.org for each package |
| Compare | Flags nonexistent packages, hallucinated versions, and declared-but-not-latest gaps |
| Gate | Nonzero exit if any row is red, so agents can fix before committing |

## Install

**Option A: self-installable marketplace (recommended)**

1. Download or clone this repo to a folder.
2. In ZCode: Plugin Marketplace -> Add -> Add Plugin Marketplace, paste that folder path.
3. Install *Dep Pin* from the market.

**Option B: manual**

Copy the folder into your ZCode workspace `plugins/` directory and add it to your local `marketplace.json`.

## Try it

```
/dep-pin check the deps in my current project
```

Expected: a table of package | declared | latest | status, with a red row for anything that does not exist or is pinned to a version the registry does not have.

## Requirements

Python 3, stdlib only. Registry queries are sequential and rate-limit friendly.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT.
