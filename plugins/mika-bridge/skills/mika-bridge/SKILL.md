---
name: mika-bridge
description: Use when the user wants to hand a task to Mika, the on-device AI agent running on their Android phone, drive the task from the desktop (send, list, poll, answer follow-up questions, fetch results, cancel), or set up the computer-to-phone connection to Mika. Based on Mika's documented computer-access interface (docs: computer.en.md, cli.en.md, computer-install.en.md, agent-quickstart.en.md).
---

# Mika Bridge workflow

Wraps the documented `mika` CLI (Mika by wangzan101, Apache-2.0; not affiliated).
The CLI is the only thing we call; we never implement the phone protocol ourselves.

Docs (cite these when explaining commands to the user):
- https://github.com/wangzan101/mika/blob/main/docs/computer.en.md
- https://github.com/wangzan101/mika/blob/main/docs/cli.en.md
- https://github.com/wangzan101/mika/blob/main/docs/computer-install.en.md
- https://github.com/wangzan101/mika/blob/main/docs/agent-quickstart.en.md

All commands below are available through the bundled script (Python 3 stdlib only).
Run it as `python3 scripts/mika_bridge.py <subcommand>` (path relative to this skill dir).
The script locates `mika` on PATH, or via `--cli /path/to/mika_cli.py`, or via
`python3 <skills-directory>/mika/scripts/mika_cli.py` when only the Mika Skill is installed.

## 0. Hard limits (state up front)

- Payments and anything that needs the user's consent can only be handled on the
  phone. Tasks from the computer never approve them; Mika itself refuses.
  If a task hits a payment/consent step, say so and stop: do NOT try to work
  around it from the desktop.
- A successful `connect`/`doctor` only proves connectivity. It does not prove
  a task will complete.
- Wi-Fi / private-VPN links are plain HTTP: trusted networks only, never print
  or share the token. Tokens are read from files, never echoed.
- The bridge "cannot see the phone". If the user has not said how to connect
  (USB vs Wi-Fi/VPN), ask once; do not guess.

## 1. Prerequisites check

1. `mika` CLI: run `python3 scripts/mika_bridge.py status`. The script prints
   install help and exits 2 when the CLI is missing. The documented install
   path (from computer-install.en.md):
   - CLI: prerequisites Python 3.10+, Git, pipx; then
     `pipx install 'git+https://github.com/wangzan101/Mika.git@<tag>#subdirectory=tools/mika'`
     where `<tag>` comes from the latest release
     (`curl -s https://api.github.com/repos/wangzan101/Mika/releases/latest`,
     `tag_name` like `v0.1.31`). Verify with `mika --version`.
   - Skill-only alternative: `python3 <skills-directory>/mika/scripts/mika_cli.py --version`.
   Offer one of these to the user; do not install silently.
2. adb: `adb` on PATH (Android platform-tools).
3. Phone: `adb devices` must list it as `device` (not `offline`/`unauthorized`).
   `unauthorized` means ask the user to allow USB debugging on the phone;
   `offline` means replug the cable.
4. Phone-side setup (user must have done this; verify by asking, not by guessing):
   official Mika APK installed, a model added in Mika, and computer access
   enabled in Settings > Connect a computer on the phone. Task API v1 needs
   APK v0.1.23 or newer. USB is recommended: it is one command on the computer,
   no touching the phone, and reachable without enabling network access.

## 2. Connect (their documented flow, USB recommended)

1. `python3 scripts/mika_bridge.py status` checks the CLI resolves
   (environment check). To list online phones use the documented CLI call
   directly via Bash: `mika devices --json` (honours `ANDROID_SERIAL`).
2. If more than one phone is online, ask the user which one. Target it with
   `--adb-serial SERIAL` (pass-through to the CLI's `--device`).
3. `python3 scripts/mika_bridge.py connect` (add `--adb-serial SERIAL` when needed).
   Wraps `mika connect --device SERIAL --json`. Errors to translate for the user:
   `unauthorized` -> allow USB debugging on the phone; `offline` -> replug;
   unreadable `connection_info` -> unlock phone, open Mika, re-run connect.
4. Wi-Fi / private VPN alternative (cable-less or remote use; off by default on
   the phone): `mika --url http://PHONE:8765 --token-file /path/to/token doctor --json`.
   The bridge supports the same via `--url` and `--token-file` flags.

## 3. Task lifecycle

USB + single phone: `python3 scripts/mika_bridge.py send "summarize my unread WeChat messages"`
With target serial: add `--adb-serial SERIAL`.

| Action | Script subcommand | Underlying CLI |
|---|---|---|
| Send task | `send "goal text"` | `mika --device SERIAL task run --goal-file task.txt --json` (file written for you; multiline-safe; `--json` on) |
| One status read | `status --task TASK_ID` | `mika task status TASK_ID --json` |
| Block up to 50s | `status --task TASK_ID --wait` | `mika task wait TASK_ID --timeout 45 --json` |
| Recent tasks | `list [--limit 10]` | `mika task list --limit 10 --json` |
| Answer open question | `answer TASK_ID "text"` | `mika task answer TASK_ID --text-file answer.txt --json` (only works on a currently open question) |
| Fetch result | `result TASK_ID` | `task wait` + `task status` until terminal state (completed/failed/cancelled), then print the result fields |
| Cancel | `cancel TASK_ID` | `mika task cancel TASK_ID --json`; `accepted` is only an acknowledgement: poll status and observe `cancelled` before reporting it stopped |

Loop shape for `result`: poll with `--wait` (script budgets each poll and never
exceeds the documented 50s server cap; add `--timeout 300` to bound the whole
wait). On a task in question state, stop the loop and ask the user for the
answer text, then `answer TASK_ID "..."` and resume polling.

Exit codes from the CLI (cli.en.md): 0 ok (task may still be active), 1 explicit
API rejection or observed failed/cancelled, 2 input/config/connection/protocol
problem, 4 write outcome unknown (phone may have accepted it; do not blindly
retry), 130 local read/wait interrupted. The script surfaces these verbatim in
its JSON output; on code 4, ask the user before re-submitting.

## 4. Output and tone

- Machine mode: every subcommand emits one JSON object with
  `{"action": ..., "ok": ..., "cli_exit": ..., "raw": ...}` unless `--human` is passed.
- To the user: report task states plainly ("running", "waiting your answer: <question>",
  "completed: <result>"), never the token, never the Wi-Fi URL credentials.
- Honest limits to state when relevant: phone must be set up; app control
  needs Android 12+ phone-control setup (chat/web/files need only Android 11);
  payments/consent happen on the phone only; the bridge cannot see the phone.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
