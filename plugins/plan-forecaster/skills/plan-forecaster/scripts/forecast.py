#!/usr/bin/env python3
"""Forecast coding-plan quota burn against the reset date from ZCode rollout logs."""
import argparse, datetime, glob, json, os, sys

def load_config():
    p = os.path.expanduser("~/.config/zcode-plan-forecaster/config.json")
    try:
        with open(p, encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        print(json.dumps({"error": "no config at %s; create it first (reset_day, "
                                   "reset_time, quota_tokens, timezone)" % p}))
        sys.exit(2)
    except json.JSONDecodeError as e:
        print(json.dumps({"error": "bad config JSON: %s" % e}))
        sys.exit(2)

def parse_logs():
    pat = os.path.expanduser("~/.zcode/cli/rollout/model-io-sess_*.jsonl")
    per_day = {}
    zero_out = turns = 0
    for path in glob.glob(pat):
        try:
            fh = open(path, encoding="utf-8")
        except OSError:
            continue
        with fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    o = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if not isinstance(o, dict):
                    continue
                ts = str(o.get("timestamp") or o.get("ts") or "")[:10]
                if len(ts) != 10:
                    continue
                usage = o.get("usage") or (o.get("response") or {}).get("usage") or {}
                def g(*names):
                    for n in names:
                        v = usage.get(n)
                        if isinstance(v, (int, float)):
                            return int(v)
                    return 0
                inp = g("inputTokens", "input_tokens", "promptTokens", "prompt_tokens")
                out = g("outputTokens", "output_tokens", "completionTokens", "completion_tokens")
                cache = g("cacheReadTokens", "cache_read_input_tokens",
                          "cacheRead", "cache_read_tokens")
                d = per_day.setdefault(ts, {"in": 0, "out": 0, "cache": 0, "turns": 0})
                d["in"] += inp; d["out"] += out; d["cache"] += cache; d["turns"] += 1
                turns += 1
                if out == 0:
                    zero_out += 1
    return per_day, turns, zero_out

def next_reset(cfg, today):
    day = int(cfg.get("reset_day", 1))
    h, m = (cfg.get("reset_time", "00:00") + ":0")[:5].split(":")
    reset = today.replace(day=min(day, 28), hour=int(h), minute=int(m),
                          second=0, microsecond=0)
    if reset <= today:
        y = reset.year + (reset.month == 12)
        mo = 1 if reset.month == 12 else reset.month + 1
        try:
            reset = reset.replace(year=y, month=mo, day=min(day, 28))
        except ValueError:
            reset = reset.replace(year=y, month=mo, day=28)
    return reset

def main():
    ap = argparse.ArgumentParser(description="plan quota forecast")
    ap.add_argument("--days", type=int, default=14)
    ap.add_argument("--check", type=int, default=0, help="task tokens to test for fit")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    cfg = load_config()
    per_day, turns, zero_out = parse_logs()
    today = datetime.datetime.now()
    reset = next_reset(cfg, today)
    days_left = max((reset - today).total_seconds() / 86400.0, 0.0)
    days = sorted(per_day)[-a.days:] if per_day else []
    total_burn = sum(per_day[d]["in"] + per_day[d]["out"] for d in days)
    n = max(len(days), 1)
    per_day_avg = total_burn / n
    quota = int(cfg.get("quota_tokens", 0))
    headroom = quota - total_burn if quota else None
    projected = per_day_avg * days_left
    fit = None
    if a.check and quota:
        fit = (a.check <= max(headroom, 0))
    out = {
        "days_left": round(days_left, 2),
        "reset_at": reset.isoformat(timespec="minutes"),
        "quota_tokens": quota,
        "burned_window_tokens": total_burn,
        "avg_per_day": round(per_day_avg),
        "projected_burn_until_reset": round(projected),
        "headroom_tokens": headroom,
        "turns": turns,
        "note": "%d/%d turns reported 0 output tokens (proxy quirk); "
                "output figures are lower bounds." % (zero_out, turns) if zero_out else None,
        "check": {"tokens": a.check, "fits": fit} if a.check else None,
    }
    if a.json:
        print(json.dumps(out, indent=2))
    else:
        print("# Plan forecast\n")
        print("Reset: %s (%.1f days left)" % (out["reset_at"], days_left))
        print("Burned (window): %s tokens, avg/day: %s" % (f"{total_burn:,}", f"{int(per_day_avg):,}"))
        print("Projected until reset: %s tokens" % f"{out['projected_burn_until_reset']:,}")
        if headroom is not None:
            print("Headroom: %s tokens" % f"{max(headroom,0):,}")
        if fit is not None:
            print("Task of %s tokens: %s" % (f"{a.check:,}", "FITS" if fit else "DOES NOT FIT, split it"))
        if out["note"]:
            print("Note: %s" % out["note"])
    sys.exit(30 if fit is False else 0)

if __name__ == "__main__":
    sys.exit(main())
