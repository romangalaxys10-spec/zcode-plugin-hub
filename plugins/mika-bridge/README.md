# Mika Bridge

Hand desktop tasks to Mika, an on-device AI agent on your Android phone. ZCode checks prerequisites, connects over USB, then drives the full task lifecycle: send, list, poll, answer follow-ups, fetch results, cancel.

## Why

Mika acts on your phone, not your computer: it can read notifications, drive phone apps, and work in apps that only exist on mobile. But its documented entry points are a raw CLI or a Skill, and nothing in ZCode speaks that. This plugin closes the gap with one stdlib wrapper, so a desktop conversation can hand a job to the phone and follow it to a result.

## How it works

| Step | What happens |
|---|---|
| Prerequisites | `adb` on PATH, phone listed as `device` in `adb devices`, `mika` CLI installed (or its documented installer path offered) |
| Connect | `mika devices` then `mika connect --device SERIAL` (USB recommended, one command, no phone taps) |
| Send | `mika task run --goal-file ... --json` |
| Follow | `mika task status`, `mika task wait` (50s blocks), `mika task list` |
| Answer | `mika task answer TASK_ID --text-file ...` for open questions |
| Result / cancel | poll to terminal state; `mika task cancel` then verify cancelled |

All of it is a thin pass-through to the `mika` CLI; this plugin never implements the phone protocol itself.

## Install

**Option A (self-installable marketplace).** Clone or download this repo, open ZCode, Plugin Marketplace > Add > Add Plugin Marketplace, paste the folder path, then Install.

**Option B (manual).** Copy the `mika-bridge` folder into your ZCode workspace `plugins/` directory and reload.

## Try it

Ask ZCode: `Use mika-bridge to ask Mika on my phone to summarize my unread WeChat messages.`
Expected: prerequisite check, one connect command, the task submitted, progress polled, and Mika's answer questions answered inline until the result comes back.

## Requirements

- Android phone with the official Mika APK installed, a model added, and computer access enabled (Settings > Connect a computer on the phone). Task API v1 requires APK v0.1.23 or newer.
- USB cable and adb (Android platform-tools) recommended. Wi-Fi / private VPN works too but is off by default and needs a token file you keep secret.
- Python 3.10+ on the desktop for the wrapper.

## Limits (honest)

- The phone must be set up and reachable first; a successful connect only proves connectivity, not that a task will succeed.
- App control (driving phone apps) needs Android 12+ and phone-control setup; chat, web, and file work need only Android 11.
- USB (or LAN/VPN with a token) is required; payments and anything needing your consent only happen on the phone. Mika itself refuses desktop-driven approvals, and this bridge states that instead of trying.
- Wi-Fi/VPN links are plain HTTP: use trusted networks only and never share the token.

## Wraps an external project

Wraps Mika by wangzan101 (Apache-2.0): https://github.com/wangzan101/mika . Not affiliated with or endorsed by the Mika project. This bridge is based on Mika's documented computer-access interface (docs: computer, cli, computer-install, agent-quickstart) and only calls the documented `mika` CLI commands. No Mika source code is copied into this plugin.

## License

MIT.

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>
