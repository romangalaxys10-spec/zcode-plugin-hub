---
name: web-ai-chats
description: Ask Qwen (chat.qwen.ai), DeepSeek (chat.deepseek.com) or Yandex Alice (alice.yandex.ru) as the user's own logged-in browser session. Use when the user says ask qwen / deepseek / alice, wants a second opinion, Qwen4 code or UX review, DeepSeek math, Russian-language Alice, brainstorm help, or types /ask-web-ai. Human-paced, no agent identity in outgoing prompts.
---

# web-ai-chats

ZCode talks to three free web chats through the user's real browser sessions.
The sites see a person using their own account, not a bot farm.

## Tools (MCP `web-ai-chats`)

- `ask_qwen` — chat.qwen.ai. Best model first: `qwen4.0-max-preview`, then `qwen3.8-max`, then `qwen3.7-plus`. Modes: `ask`, `agent`, `web_dev`, `research`, `search`, `image`, `video`.
- `ask_deepseek` — chat.deepseek.com web session (headless HTTP, Firefox token).
- `ask_alice` — alice.yandex.ru (YandexGPT). `pro: true` for Продвинутый режим.
- `ask_web_ai` — one entry, `provider: auto|qwen|deepseek|alice`, with fallback.
- `ask_parallel` — same question to several chats at once (council).
- `route_tasks` — fan a list of tasks; each goes to its best provider, all run concurrently.
- `web_ai_status` — call this first when anything misbehaves.
- `web_ai_models` — live Qwen model table.

All ask tools accept `apex`:
- omit → auto (Apex protocol on for coding / review / UX / architecture asks)
- `apex: true` → force the principal-engineer derivation protocol
- `apex: false` → plain question, no protocol

## When to pick which

- Coding, code review, UX/UI, long agentic plan, English brainstorm → `ask_qwen` (Qwen4). Mode `web_dev` for interface work, `agent` for multi-step, `research` for deep research.
- Second opinion, math, "what would another model say" → `ask_deepseek` (`think: true` for hard problems).
- Russian question, Yandex-flavored web, third opinion → `ask_alice`.
- Not sure → `ask_web_ai` with `provider: auto`.
- Several independent tasks → `route_tasks { tasks: ["review this diff", "what is 2^16", "какие новости по YandexGPT"] }`.
- Same question to a council → `ask_parallel { question, providers: ["qwen","deepseek","alice"] }`.

Safari adapters (Qwen, Alice) are serialized internally; DeepSeek runs in parallel with them.

## Human rules (do not break these)

1. Never start the question with "You are an AI agent", "You are ZCode", "As an assistant...".
2. Send the question the way the user would type it.
3. Do not hammer: one follow-up at a time; the bridge already spaces calls out.
4. Captchas are solved by the human in the Safari window. The bridge never auto-solves them.
5. Use the user's own logged-in sessions. Do not create accounts.
6. Firefox extraction reads only the DeepSeek `userToken` from the chat.deepseek.com profile. Safari AppleScript is required by the Qwen/Alice typers; turn it off if you do not use those providers.

## One-time setup

Do **not** use ZCode's in-app browser for Google OAuth. Google rejects that
webview ("JavaScript is turned off"). Use Safari or Firefox for DeepSeek login.
The human solves captchas and Google in the real browser. Never auto-solve a captcha.

- **DeepSeek**: open `https://chat.deepseek.com/sign_in` in Safari. Close the
  "Abnormal usage environment" modal (`.ds-modal-content__close`) if it appears.
  Click `Log in with Google` (a `div[role=button]`, not a `<button>`). After the
  composer is visible, read `localStorage.userToken` via Safari AppleScript and
  hand it to the plugin's token store without printing it. Firefox profile
  extraction remains a fallback (it only reads the DeepSeek `userToken`).
- **Qwen**: sign in once at chat.qwen.ai in Safari (Google / GitHub / Apple / email). Qwen4-Max-Preview needs a login. Safari → Develop → Allow JavaScript from Apple Events.
- **Alice**: open alice.yandex.ru once. Basic mode often works anonymous; Pro needs a Yandex login in Safari.

## Example

`ask_qwen { "question": "Review this component for a11y and layout bugs: <paste>", "mode": "web_dev" }`

Expected: an answer attributed to `qwen4.0-max-preview` (or the next model if Qwen4 is unavailable), via `http` or `safari`.

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
