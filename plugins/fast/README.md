# Fast Mode

Speed protocol for hot-path requests: one bash call, one line back, zero ceremony.
Pairs with fable (shortcut corpus, ULTRA speed reply style) and smart (escalation
clause for real reasoning).

## Why

An agent turn's wall-clock is mostly ceremony: LLM turns, tool round-trips, todo
churn. Measured 0.6 s of real send inside a 1-4 min turn. Fast mode strips the
ceremony for hot-path operations: sends, lookups, checks.

## Rules

1. **One bash call. One line back.** No todo writes, no file checks, no daemon
   probes, no verification readbacks.
2. **Prefer the shortcut script.** Check the fable corpus (`~/.fable/corpus.jsonl`)
   or the project's `.smart/workflows.md`; second runs are ~100x faster.
3. **The one line must carry success/failure** (ok/exit code).
4. **No shortcut yet, op will repeat:** build it this turn, record it in the fable
   corpus.
5. **ULTRA speed reply style.** Answer first, terse preamble.
6. **Escalation clause:** architecture, concurrency, security: not fast-path. Hand
   off to the smart loop.

## Install

Clone or download this repo, then in ZCode: **Plugin Marketplace -> Add -> Add
Plugin Marketplace**, paste the folder path, install *Fast Mode*.

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT.
