# Live Desk

A read-only local web page for watching ZCode work: live sessions, conversation
views, and today's token burn, refreshing every 5 seconds. Desktop cousin of
Mika's task desk (github.com/wangzan101/mika, Apache-2.0; inspired the design,
no code shared).

## Why

Long agent runs are invisible. Live Desk gives you the monitor Mika has: open a
link, watch sessions update, answer nothing, touch nothing.

## How it works

| | |
|---|---|
| Secret link | Binds 127.0.0.1, random port, random path; the link is the key; wrong token = 404 |
| Sessions | The 40 most recently updated non-archived sessions, with message counts |
| Conversation | Full text view of the picked session, roles color-coded |
| Usage | Today's turns and in/out tokens from the rollout logs |
| Read-only | The sqlite store opens mode=ro; the server writes nothing, ever |

## Install

1. Clone or download this repo to a folder.
2. In ZCode: Plugin Marketplace -> Add -> Add Plugin Marketplace, paste that folder path.
3. Install *Live Desk*.

## Try it

```
/live-desk
```

Expected: a http://127.0.0.1 link; open it and watch sessions refresh.

## Honest limits

Monitor, not archive: message text truncates at 4000 chars, 40 sessions listed.
Token output figures are lower bounds when the proxy logs 0 output tokens.


<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>


## License

MIT.
