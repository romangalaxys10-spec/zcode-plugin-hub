# Session Fork

Fork any ZCode session at any turn into a new branch. ZCode's session store
already has the fork primitives (`session.parent_id`, message chains); this
plugin exposes them, implementing on the desktop/CLI side what
[zai-org/feedback#1313](https://github.com/zai-org/feedback/issues/1313)
requests for web chat.

## Why

To try a different approach from an earlier point you either copy-paste context
into a new chat or edit an old turn and lose the original answers. Forking
keeps the original untouched and gives the branch its own session you can
resume from the session list.

## How it works

| Step | What happens |
|------|--------------|
| turns | Lists a session's messages with sequence numbers so you pick the branch point |
| fork | Copies session + messages + parts up to that turn into a new session (parent_id set, all ids remapped) |
| Safety | Timestamped full backup of the store before every write; one transaction; foreign-key check after; dry-run mode |

## Install

1. Clone or download this repo to a folder.
2. In ZCode: Plugin Marketplace -> Add -> Add Plugin Marketplace, paste that folder path.
3. Install *Session Fork*.

## Try it

```
/session-fork
```

Expected: the 20 most recent sessions are listed, you pick one and a turn,
a dry-run shows the copy count, and the fork lands in your session list as
"Title (fork)".

## Honest limits

Copy-only: the source session is never modified. Copies session, messages and
parts; queued inputs and todos are not copied (v1 scope). Tested against the
current store schema; if ZCode changes its schema, re-verify on a copy of the
store first.


<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>


## License

MIT.
