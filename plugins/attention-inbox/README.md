# Attention Inbox

Human-in-the-loop queue for ZCode: what needs a person, nothing else.

> **Attribution**: panel rule from
> [deepseek-ai/dsh-superagent-prototype](https://github.com/deepseek-ai/dsh-superagent-prototype) (MIT):
> "Take as little human attention as possible, and give as much value as possible."
> Complements AntiGem approvals and jarvis-tasks.

## Why

live-desk watches sessions. jarvis-tasks tracks delegated jobs. This is the queue of things you must answer: force-push?, which model?, stalled build. Healthy work takes no space.

## How it works

| Piece | What it does |
|-------|--------------|
| Store | `~/.zcode/attention/inbox.jsonl` |
| CLI | `add`, `list`, `resolve`, `pending-count`, `show` |
| Kinds | approval, question, stalled, failed, review |

## Install

Already in `~/.zcode/workspace/default/plugins/attention-inbox`. Restart ZCode or Plugin Marketplace → Get.

## Try it

```
/attention-inbox may I force push main
/attention-inbox list
```

## Requirements

Python 3 (stdlib only).

## Limits

Not a UI. Not a notification service (pair with phone-bridge). The agent must end the turn after `add`.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT. See LICENSE.
