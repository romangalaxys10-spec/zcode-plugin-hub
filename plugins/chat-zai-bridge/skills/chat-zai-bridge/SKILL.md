---
name: chat-zai-bridge
description: Use the free GLM models on chat.z.ai from ZCode through the chat-zai-bridge MCP tools (zai_status, zai_models, zai_ask). Covers how the bridge talks to chat.z.ai, what to do when the site demands its slide captcha, and token/limits setup. Use when the user asks to ask chat.z.ai, use free GLM, zai, GLM-5.x free models, or route a question through chat.z.ai.
---

# chat-zai-bridge

ZCode talks to chat.z.ai's own web API (the same endpoints its web app uses) with a guest or personal session token. Completions are free models: GLM-5.3-Flash, GLM-5.3, GLM-5.2 are visible to guest sessions today.

## Tools

- `zai_status` - token source, model count, site default model. Call first when anything misbehaves.
- `zai_models` - the model list with context sizes and vision/thinking flags.
- `zai_ask` - one completion. Args: `question` (or `messages` array), `model` (default: site default), `thinking`, `web_search`, `no_browser`.

## The captcha rule (why zai_ask sometimes opens Safari)

Measured 2026-10-25: `POST /api/v2/chat/completions` answers `FRONTEND_CAPTCHA_REQUIRED` when the request does not carry a `captcha_verify_param`. That param only exists after a human completes chat.z.ai's own Aliyun slide puzzle inside the real page. So:

1. `zai_ask` first tries the direct API (works whenever the site is not asking for a puzzle).
2. On `FRONTEND_CAPTCHA_REQUIRED` it opens chat.z.ai in Safari, injects the site's own captcha widget, and waits up to 2 minutes for you to slide it. Then it retries from inside the page and streams the answer back.
3. `no_browser: true` skips step 2 and returns guidance instead.

Safari one-time setup (only needed for step 2): Safari > Settings > Advanced > "Show Develop menu", then Develop > Allow JavaScript from Apple Events, and approve the macOS automation prompt on first use.

## Tokens

No setup needed: the bridge fetches a guest token (`GET /api/v1/auths/`) and caches it at `~/.config/zai-bridge/guest-token.json` (refreshed on auth failure). For your own account: put the Bearer token from chat.z.ai's page (`localStorage.token`) into `~/.config/zai-bridge/token` or `ZAI_TOKEN`.

## The provider (models in ZCode's selector)

A local Anthropic-protocol proxy (`proxy/zai-anthropic-proxy.mjs`) exposes the same models at `http://127.0.0.1:8487/v1/messages` and is registered in `~/.zcode/v2/config.json` as the **Chat Z.ai Free** provider (GLM-5.3-Flash, GLM-5.3, GLM-5.2). It is kept running by the LaunchAgent `com.d.zai-anthropic-proxy` (logs: `~/.zcode/v2/logs/zai-anthropic-proxy.log`). Every completion executes inside the real chat.z.ai page in Safari, so expect the browser to come forward when a captcha slide is demanded, and expect per-call latency of a few seconds (browser round trip). Tool calling is prompt-encoded (the model emits ```tool_use blocks) and translated back to Anthropic `tool_use` blocks. If ZCode reports the provider unreachable, check `curl http://127.0.0.1:8487/healthz` and `launchctl load ~/Library/LaunchAgents/com.d.zai-anthropic-proxy.plist`.

## Limits and etiquette

Free web-session models: expect rate limits, concurrency limits (`MODEL_CONCURRENCY_LIMIT`), and "Model not available for current user level" on hidden models (guests see the three visible ones). Do not hammer it; it is a web session, not an API plan. Unofficial bridge: not affiliated with Z.ai; heavy automated use can get the session flagged.

## Example

Ask with a specific model, no thinking:

`zai_ask { "question": "summarize this diff: ...", "model": "x-preview-l" }`

## Smart routing: ICM / Swarmstorm / Orchestra

When this skill's work is more than a chat reply, follow the `route-icm-swarm` skill (llm-orchestra).

First match wins: combined pipeline+parallel → ICM stages + Swarmstorm workers; sequential resumable → ICM; independent parts → Swarmstorm; multi-model roles → orchestra; trivial → in-chat. Form first on /smart, /fable, /swarm. Skip in /fast. Never invent a board or model reply.
