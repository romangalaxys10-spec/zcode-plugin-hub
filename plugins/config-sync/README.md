# Config Sync

One config to rule them all: keep your providers and MCP servers in a single
canonical file and render every coding harness's format from it.

## Why

The same MCP server needs a different stanza in ZCode, Claude Code, Cline,
OpenCode and Goose, and they drift. Half the support threads in agent Discords
are transport mismatches between clients. Config Sync makes one file the truth.

## How it works

| Step | What happens |
|------|--------------|
| Canonical | One 0600 JSON with providers and mcpServers; env var NAMES only, never values |
| Render | Per-target config files in each tool's real format, with dry-run diffs |
| Guard | Refuses to write secret values; refuses to overwrite differing files without --force |

## Install

1. Clone or download this repo to a folder.
2. In ZCode: Plugin Marketplace, Add, Add Plugin Marketplace, paste that folder path.
3. Install *Config Sync*, then create the canonical file.

## Try it

```
/config-sync --dry-run
```

Expected: a diff per target tool, nothing written until you drop --dry-run.

## Honest limits

Formats covered are the documented shapes at time of writing; if a tool
changes its config schema, check its docs before trusting a render.


<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>


## License

MIT.
