# web-ai-chats

ZCode asks **Qwen**, **DeepSeek** and **Yandex Alice** through the user's own
logged-in browser sessions. The sites see a person using their account, not a
scraper. Unofficial. Personal web-session use only.

[![Install with ZCode](https://img.shields.io/badge/ZCode-plugin-6c5ce7)](https://z.ai)

Coupon **R0K78RJKNW** takes 10% off [z.ai](https://z.ai). Invite **ALWM9JUA** if you are setting up [ZCode](https://z.ai).

## What it does

| Provider | Site | Path | Best at |
|---|---|---|---|
| Qwen | chat.qwen.ai | HTTP with your token, then real Safari typing | Qwen4 code, UX/UI, agent mode, deep research, image/video |
| DeepSeek | chat.deepseek.com | HTTP with your Firefox session token | Second opinion, math, think mode |
| Alice | alice.yandex.ru | Real Safari typing on the Alice page | Russian, YandexGPT 5 Lite/Pro |

Qwen model chain (best first, auto fallback):

1. `qwen4.0-max-preview` (Qwen4-Max-Preview) — flagship, needs login
2. `qwen3.8-max`
3. `qwen3.7-plus`

Qwen modes map to the composer pills: Agent Mode, Web Dev, Create Image,
Create Video, Web search, Deep Research.

## Human rules (built in)

- Outgoing prompts never say "I am an agent / ZCode / bot".
- Questions go as the user would type them.
- Calls are spaced out per provider (seconds, not milliseconds).
- Captchas are handed to the human in the Safari window. Never auto-solved.
- Your own logged-in sessions only. No throwaway accounts.
- These are web sessions, not API plans. Keep volume modest.

## MCP tools

```
ask_qwen        { question, model?, mode?, web_search?, think?, prefer?, apex? }
ask_deepseek    { question, think?, search?, timeout_seconds?, apex? }
ask_alice       { question, pro?, new_chat?, apex? }
ask_web_ai      { question, provider?: auto|qwen|deepseek|alice, ... }   # fallback chain
ask_parallel    { question, providers?: [qwen, deepseek, alice] }         # council
route_tasks     { tasks: string[] | {question, provider?}[] }             # split + fan out
web_ai_status   {}
web_ai_models   {}
```

Smart router: coding/UX → Qwen4, math/second opinion → DeepSeek, Russian → Alice.
Safari providers are serialized; DeepSeek runs alongside. Failed provider falls to the next.

Slash command: `/ask-web-ai qwen Review this diff for race conditions: ...`

## One-time setup

**macOS + Safari** (Qwen, Alice):

1. Safari → Settings → Advanced → Show Develop menu.
2. Develop → Allow JavaScript from Apple Events.
3. Open chat.qwen.ai and sign in once. The tab can stay; after login the bridge parks it off-screen.
4. Open alice.yandex.ru once. Basic mode often works without login; Pro needs a Yandex account.

**Firefox** (DeepSeek):

1. Open chat.deepseek.com in Firefox and log in.
2. First ask auto-extracts the session token from that profile (geckodriver at `~/.local/bin/geckodriver`).
3. Token lives in macOS Keychain + `~/.cache/deepseek-web-use/token.json` (0600). Never paste it into chat.

Optional: put `localStorage.token` from chat.qwen.ai into `~/.config/qwen-bridge/token` (0600) to let the HTTP path try first.

## Apex protocol

Coding, review, UX and architecture asks get a principal-engineer reasoning
protocol prepended (derive, don't pattern-match; assumption ledger; design
space; failure modes; falsifiable check). Casual questions stay plain.

- omit `apex` → auto
- `apex: true` → always
- `apex: false` → never

The protocol never tells the site it is talking to an agent.

## Alice HTTP path (unverified)

Community write-ups ([smka/YandexGPT](https://github.com/smka/YandexGPT),
habr 803243) describe a `Yandex_CGI` cookie POST. That endpoint is **not
verified** from this machine. Default is Safari. If you export `YANDEX_CGI`
the bridge will probe two likely URLs and fall back to Safari on any miss.
Based on those public posts, not independently confirmed.

## Files

```
mcp/web-ai-chats.mjs     MCP stdio server
lib/humanize.mjs         pacing + no-agent-identity rules
lib/safari.mjs           real-Safari human typer
lib/qwen.mjs             Qwen adapter + model chain
lib/alice.mjs            Alice adapter
lib/deepseek/            vendored DeepSeek web client (proven)
skills/web-ai-chats/     skill
commands/ask-web-ai.md   /ask-web-ai
```

## Not affiliated

Not affiliated with Alibaba/Qwen, DeepSeek, or Yandex. Heavy automated use can
get a personal session flagged. If a site asks you to stop, stop.

## License

MIT
