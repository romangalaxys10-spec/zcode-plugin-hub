# Plan Forecaster

Know whether a task fits in your remaining coding-plan quota before you start
it, not halfway through.

## Why

Forum posts like "My coding plan drains!!!" and "reset cards disappeared a day
before the date" are the same bug: nobody sees burn against the reset date.
Plan Forecaster projects your rollout-log burn forward and gates big tasks.

## How it works

| Step | What happens |
|------|--------------|
| Setup | One 0600 config: reset day, quota, timezone |
| Forecast | Parses rollout logs, projects burn to reset date, shows headroom |
| Guard | `--check N` exits 30 when a task of N tokens does not fit; the agent then splits or defers |

## Install

1. Clone or download this repo to a folder.
2. In ZCode: Plugin Marketplace, Add, Add Plugin Marketplace, paste that folder path.
3. Install *Plan Forecaster*, then create the config.

## Try it

```
/plan-forecaster check 40000000
```

Expected: FIT or SPLIT verdict with days remaining and projected burn.

## Honest limits

Token counting depends on what rollout logs record; the outputTokens=0 proxy
quirk makes output figures a lower bound. Estimates of task cost are just that.


<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>


## License

MIT.
