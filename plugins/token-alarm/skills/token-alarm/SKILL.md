---
name: token-alarm
description: "Use when the user wants to track a time-limited free-token promo window (e.g. a z.ai off-peak token drop that must be claimed within about 8 hours) and be alerted before it closes. Triggers: 'watch this token window', 'remind me when the off-peak drop is open', 'will I miss the token claim', 'set up token alarm'."
---

# Token Alarm

Honest design statement, say it to the user when relevant:

- This plugin computes window state from a local config and prints a status
  plus an alert message. It cannot auto-claim anything: claiming is the user
  clicking in the browser or app. The alarm exists so the claim click
  happens while the window is still open.
- Scheduling belongs to the user's side: a cron automation, `cron(8)`, or a
  manual re-run. The check script itself runs one-shot per invocation.
- If the phone-bridge plugin is installed, the ALERT step prints the exact
  `tg_notify.py` command to send. The script never shells out itself.
- The optional HTTP check only corroborates (does the claim page answer, is
  the marker there). It never changes the time-based state. A failed fetch
  is reported, not treated as a closed window.

Config lives at `~/.config/zcode-token-alarm/config.json`, 0600. The check
script is `scripts/window_check.py` (relative to this skill dir). Stdlib
only, cross-OS.

## Workflow

### 1. SETUP (first use)

1. Ask the user for: window name(s), start/end time (`HH:MM`), timezone
   (default local), optional days of week, optional claim URL and marker
   string, and an expiring-soon threshold in minutes (default 30).
2. Write the config:

   ```bash
   mkdir -p ~/.config/zcode-token-alarm
   cat > ~/.config/zcode-token-alarm/config.json <<'EOF'
   {
     "windows": [
       {
         "name": "z.ai off-peak",
         "start": "00:00",
         "end": "08:00",
         "timezone": "UTC",
         "claim_url": "https://z.ai/pricing",
         "marker": "off-peak",
         "expiring_soon_minutes": 30
       }
     ]
   }
   EOF
   chmod 600 ~/.config/zcode-token-alarm/config.json
   ```

3. Validate it: `python3 scripts/window_check.py` must exit 0, 10, or 11
   (all three are healthy, depending on the clock). Exit 2 means a config
   error; fix and re-run.

### 2. WATCH (on a schedule)

Run the check periodically. The user picks the cadence; every 5 to 15
minutes is the sane range for an 8-hour window.

```bash
python3 scripts/window_check.py
```

Exit codes: 0 = all windows closed, 10 = at least one open, 11 = at least
one expiring-soon. A cron automation can react to the exit code. The
markdown status on stdout is safe to log.

Overnight windows are supported: when `end` is earlier than `start`, the
window crosses midnight and counts as open after start or before end.

### 3. ALERT

On exit 10 or 11, or when the user asks for the alert message:

```bash
python3 scripts/window_check.py --notify --banner
```

Output:
- the markdown status,
- a loud terminal banner when a window is active (`--banner`),
- the exact message to send, and, when
  `~/.config/zcode-phone-bridge/config.json` exists, the phone-bridge command
  line to run (outbound ping only; the script sends nothing itself).

If phone-bridge is not installed, say so: terminal banner only.

### 4. BURN (optional, in an open window)

When a window is open, read the user's backlog file (user-supplied path,
e.g. `~/backlog/heavy-tasks.md`, one task per line) and list up to 3 heavy
batch tasks worth spending tokens on now: bulk refactors, mass migrations,
long crawls, or pre-generated artifacts. Sort by token cost, not by value,
because the point is to burn the promo tokens before they lapse. If no
backlog file exists, ask the user for the path or skip this step.

## Guardrails

- Never claim tokens, never fill out forms, never click. The user does that.
- Do not put the claim URL's credentials or cookies anywhere; the check is
  a bare GET of a public page.
- Keep the config 0600; it names promo mechanics and may contain URL tokens.
- If the user wants to automate the cron side, they can; this plugin does
  not install cron entries itself.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
