---
description: Drive a task on the user's Android phone via Mika (mika CLI bridge).
allowed-tools: Read, Bash
argument-hint: <task goal text to hand to Mika on the phone>
---
Invoke the `mika-bridge` skill with this input: **$ARGUMENTS**

The skill runs `python3 scripts/mika_bridge.py` from the skill directory:
prerequisites check, connect, then the task lifecycle (send/list/status/
answer/result/cancel). If $ARGUMENTS is empty, run the prerequisite check and
`connect` only, and ask what task to send. Never attempt to approve payments
or consent steps from the desktop: those happen on the phone only.
