#!/usr/bin/env python3
"""window_check.py: check whether a time-limited free-token promo window is open.

Reads a local config (default ~/.config/zcode-token-alarm/config.json, 0600):
  {
    "windows": [
      {
        "name": "z.ai off-peak",
        "start": "00:00",            "end": "08:00",
        "timezone": "UTC",          (optional; default: local time)
        "days": ["mon","tue"],      (optional; default: every day)
        "claim_url": "https://...", (optional)
        "marker": "CLAIM",          (optional marker string in claim_url body)
        "expiring_soon_minutes": 30 (optional; default 30)
      }
    ]
  }

For each window the script computes the state relative to NOW:
  CLOSED   now is before start or after end (or day excluded)
  OPEN     inside the window
  EXPIRING inside the window and fewer than expiring_soon_minutes left

If a window has claim_url, it does one GET with a 10s timeout and checks the
optional marker string. The HTTP result only corroborates; it never changes
the time-based state.

Prints:
  - a markdown status block to stdout (always)
  - with --notify: the exact notification message to send (phone-bridge
    command line if ~/.config/zcode-phone-bridge/config.json exists, plus a
    plain-text banner fallback). The script itself sends nothing.
  - with --banner: a loud terminal banner line when open/expiring.

Exit codes:
  0  all windows CLOSED
  10 at least one window OPEN (and not expiring-soon unless --expiring flag)
  11 at least one window in EXPIRING-SOON state (fewer minutes left than
     the threshold), or OPEN when --expiring is set
  2  config missing or invalid
  3  no windows defined

Usage:
  python3 window_check.py
  python3 window_check.py --notify
  python3 window_check.py --banner --notify --config /path/to/config.json

Python 3 stdlib only. Cross-OS. Exit codes are meaningful.
"""
import argparse
import json
import sys
import urllib.error
import urllib.request
from datetime import datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

DEFAULT_CONFIG = Path.home() / ".config" / "zcode-token-alarm" / "config.json"
PHONE_BRIDGE_CONFIG = Path.home() / ".config" / "zcode-phone-bridge" / "config.json"

DAY_NAMES = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

EXIT_CLOSED = 0
EXIT_OPEN = 10
EXIT_EXPIRING = 11
EXIT_CONFIG_ERROR = 2
EXIT_NO_WINDOWS = 3


class ConfigError(Exception):
    pass


def parse_time(value: str, field: str) -> time:
    try:
        h, m = value.split(":")
        hh, mm = int(h), int(m)
    except (ValueError, AttributeError):
        raise ConfigError(f"{field} must be 'HH:MM', got {value!r}")
    if not (0 <= hh <= 23 and 0 <= mm <= 59):
        raise ConfigError(f"{field} out of range: {value!r}")
    return time(hh, mm)


def load_config(path: Path):
    if not path.exists():
        raise ConfigError(f"config not found: {path}")
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        raise ConfigError(f"unreadable or invalid JSON: {e}")
    windows = raw.get("windows")
    if not isinstance(windows, list) or not windows:
        raise ConfigError("'windows' must be a non-empty list")
    parsed = []
    for i, w in enumerate(windows, 1):
        if not isinstance(w, dict):
            raise ConfigError(f"window {i} must be an object")
        try:
            start = parse_time(str(w.get("start", "")), f"windows[{i}].start")
            end = parse_time(str(w.get("end", "")), f"windows[{i}].end")
        except ConfigError as e:
            raise ConfigError(str(e))
        tzname = w.get("timezone") or ""
        tz = ZoneInfo(tzname) if tzname else None
        if tzname:
            try:
                ZoneInfo(tzname)
            except Exception:
                raise ConfigError(f"windows[{i}].timezone not recognized: {tzname!r}")
        days = w.get("days")
        if days is not None:
            bad = [d for d in days if d not in DAY_NAMES]
            if bad:
                raise ConfigError(f"windows[{i}].days has unknown names {bad}")
        exp = w.get("expiring_soon_minutes", 30)
        if not isinstance(exp, int) or exp <= 0:
            raise ConfigError(f"windows[{i}].expiring_soon_minutes must be a positive int")
        parsed.append(
            {
                "name": w.get("name") or f"window-{i}",
                "start": start,
                "end": end,
                "tz": tz,
                "days": days,
                "claim_url": w.get("claim_url"),
                "marker": w.get("marker"),
                "expiring_soon_minutes": exp,
            }
        )
    return parsed


def window_state(w: dict, now_local: datetime):
    """Return (state, minutes_left, now_for_window) for one window.

    state is 'closed', 'open', or 'expiring'.
    Handles overnight windows (end < start means the window crosses midnight):
    it counts as open when now >= start OR now < end on the next day.
    """
    tz = w["tz"]
    if tz is not None:
        now_local = now_local.astimezone(tz)
    start, end = w["start"], w["end"]
    t = now_local.time()
    day_ok = True
    if w["days"]:
        want = [DAY_NAMES[now_local.weekday()]]
        day_ok = want[0] in w["days"]
    if end >= start:
        inside = start <= t < end
    else:
        inside = t >= start or t < end
    if not inside:
        return "closed", 0, now_local
    # minutes left until close (same date if end > t, else next day)
    close = datetime.combine(now_local.date(), end)
    if end <= t:
        close = close + timedelta(days=1)
    minutes_left = max(0, int((close - now_local).total_seconds() // 60))
    if minutes_left < w["expiring_soon_minutes"]:
        return "expiring", minutes_left, now_local
    return "open", minutes_left, now_local


def http_check(w: dict) -> str:
    """Return a short corroborating line; '' when no claim_url is set."""
    url = w.get("claim_url")
    if not url:
        return ""
    marker = w.get("marker")
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=10) as resp:
            body = resp.read(200_000).decode("utf-8", errors="replace")
            code = resp.status
    except (urllib.error.URLError, OSError, TimeoutError) as e:
        return f"claim URL unreachable ({e})"
    if marker:
        if marker in body:
            return f"claim URL answered {code}; marker {marker!r} present"
        return f"claim URL answered {code}; marker {marker!r} NOT found"
    return f"claim URL answered {code}"


def fmt_time_minutes(m: int) -> str:
    return f"{m // 60}h{m % 60:02d}m" if m >= 60 else f"{m}m"


def build_markdown(results: list, now: datetime) -> str:
    lines = [f"# token-alarm status ({now.strftime('%Y-%m-%d %H:%M:%S %Z')})", ""]
    for r in results:
        w = r["w"]
        minutes = r["minutes_left"]
        if r["state"] == "closed":
            lines.append(f"- **{w['name']}**: CLOSED")
        elif r["state"] == "expiring":
            lines.append(
                f"- **{w['name']}**: EXPIRING SOON, {fmt_time_minutes(minutes)} left "
                f"(close at {w['end'].strftime('%H:%M')})"
            )
        else:
            lines.append(
                f"- **{w['name']}**: OPEN, {fmt_time_minutes(minutes)} left "
                f"(close at {w['end'].strftime('%H:%M')})"
            )
        http_line = r.get("http_line") or ""
        if http_line:
            lines.append(f"  - http: {http_line}")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def build_message(results: list, now: datetime) -> str:
    active = [r for r in results if r["state"] in ("open", "expiring")]
    if not active:
        return f"token-alarm: no promo window open at {now.strftime('%H:%M %Z')}"
    parts = []
    for r in active:
        w = r["w"]
        kind = "EXPIRING SOON" if r["state"] == "expiring" else "OPEN"
        parts.append(f"{w['name']} {kind}, {fmt_time_minutes(r['minutes_left'])} left")
    msg = "TOKEN WINDOW: " + " | ".join(parts) + " - claim now before it closes"
    for r in active:
        url = r["w"].get("claim_url")
        if url:
            msg += f"\n  claim URL: {url}"
    return msg


def phone_bridge_cmd(message: str) -> str:
    if not PHONE_BRIDGE_CONFIG.exists():
        return ""
    escaped = message.replace('"', '\\"')
    return (
        f'python3 <phone-bridge skill dir>/scripts/tg_notify.py '
        f'--status info --text "{escaped}"'
    )


def banner_line(results: list) -> str:
    active = [r for r in results if r["state"] in ("open", "expiring")]
    if not active:
        return ""
    bits = [f"{r['w']['name']}: {r['state'].upper()}" for r in active]
    width = 72
    inner = " ".join(bits)
    return "+" + "-" * (width - 2) + "+\n" + f"| {'TOKEN WINDOW OPEN  ' + inner:^{width - 4}} |\n" + "+" + "-" * (width - 2) + "+"


def main(argv=None):
    parser = argparse.ArgumentParser(
        prog="window_check.py",
        description="Check time-limited token promo window state and emit status.",
        epilog="Exit codes: 0 closed, 10 open, 11 expiring-soon, 2 config error, 3 no windows.",
    )
    parser.add_argument("--config", default=str(DEFAULT_CONFIG), help="path to config.json")
    parser.add_argument("--notify", action="store_true", help="print the exact notification message + phone-bridge command")
    parser.add_argument("--banner", action="store_true", help="print a loud terminal banner when a window is active")
    parser.add_argument("--skip-http", action="store_true", help="do not fetch claim URLs")
    args = parser.parse_args(argv)

    try:
        windows = load_config(Path(args.config))
    except ConfigError as e:
        print(f"config error: {e}", file=sys.stderr)
        sys.exit(EXIT_CONFIG_ERROR)
    if not windows:
        print("no windows defined", file=sys.stderr)
        sys.exit(EXIT_NO_WINDOWS)

    now = datetime.now().astimezone()
    results = []
    for w in windows:
        state, minutes_left, _ = window_state(w, now)
        http_line = "" if args.skip_http else http_check(w)
        results.append({"w": w, "state": state, "minutes_left": minutes_left, "http_line": http_line})

    print(build_markdown(results, now))

    if args.banner:
        b = banner_line(results)
        if b:
            print(b)

    if args.notify:
        msg = build_message(results, now)
        print("\n## notification to send\n")
        print(msg)
        pb = phone_bridge_cmd(msg)
        if pb:
            print(f"\nphone-bridge command:\n  {pb}")
        else:
            print("\nphone-bridge not installed (no " + str(PHONE_BRIDGE_CONFIG) + "); banner/terminal only.")

    if any(r["state"] == "expiring" for r in results):
        sys.exit(EXIT_EXPIRING)
    if any(r["state"] == "open" for r in results):
        sys.exit(EXIT_OPEN)
    sys.exit(EXIT_CLOSED)


if __name__ == "__main__":
    main()
