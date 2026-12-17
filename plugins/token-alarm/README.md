# Token Alarm

Never miss a time-limited free-token window again. Watches off-peak promo drops
(like the z.ai 300M-token, 8-hour windows) and alerts you the minute they open,
on your desktop or your phone.

## Why

The best free token offers are time-boxed: they open during off-peak hours and
vanish within hours. People literally stay up all night so they do not miss the
claim window. Token Alarm turns that into a config file and a scheduled check.

## How it works

| Step | What happens |
|------|--------------|
| Setup | One 0600 config: window start/end, timezone, optional claim-page URL |
| Watch | `window_check.py` computes closed / open / expiring with minutes left, exit codes 0/10/11 for cron use |
| Alert | Loud terminal banner plus the exact message to send; with phone-bridge installed, the ready-to-run Telegram command |
| Burn | Suggests 3 heavy batch tasks from your backlog worth running inside the window |

## Install

1. Clone or download this repo to a folder.
2. In ZCode: Plugin Marketplace -> Add -> Add Plugin Marketplace, paste that folder path.
3. Install *Token Alarm*, then run `/token-alarm setup`.

## Try it

```
/token-alarm setup
```

Then schedule a check every 15 minutes (any cron/scheduler). Expected: an alert
with minutes-remaining the moment your configured window opens.

## Honest limits

It cannot claim anything for you; claiming stays a human click. The optional URL
check only looks for a marker string you configure.


<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>

## License

MIT.
