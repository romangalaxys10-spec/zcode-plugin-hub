# chat-zai-bridge

A ZCode plugin that bridges ZCode to the **free GLM models on chat.z.ai**: ZCode becomes a layer on top of chat.z.ai's own web session. Unofficial, not affiliated with Z.ai.

Built with the rea (github.com/morluto/rea) methodology: chat.z.ai's web bundle was reverse engineered to map its API before any code was written.

## What was learned from chat.z.ai (verified 2026-10-25 with live probes)

| Endpoint | Behavior |
| --- | --- |
| `GET /api/v1/auths/` | Hands a guest JWT to anyone. No sign-in needed. |
| `GET /api/models` | Model list for the session. Guests see `x-preview-l` (GLM-5.3-Flash), `glm-5.3`, `glm-5.2` unhidden; 12 more hidden (GLM-4.5/4.6V/4.7, Z1, deep-research...). |
| `GET /api/config` | `default_models` (currently `glm-5.3`), feature flags. |
| `POST /api/v2/chat/completions` | SSE stream with `phase` events (`thinking` / `answer` / `tool_call` / `other` / `done`). Gated: answers `FRONTEND_CAPTCHA_REQUIRED` unless the request carries `captcha_verify_param` from chat.z.ai's own Aliyun slide captcha (SceneId `didk33e0`, region `sgp`, loaded from `o.alicdn.com/captcha-frontend/aliyunCaptcha/AliyunCaptcha.js`). The web app also sends `X-FE-Version: prod-fe-1.1.115` and an `X-Signature`. |

The old `POST /api/v1/chat/completions` is gone (`404 Not Found`).

## Design decision (the honest one)

The captcha and the signature are chat.z.ai's anti-bot controls. This plugin does **not** reimplement `X-Signature` and does **not** solve the captcha automatically. Instead, `zai_ask`:

1. Tries the direct API with a guest (or your personal) token.
2. When the site demands the puzzle, drives **Safari via AppleScript** to chat.z.ai, injects the site's own captcha widget, and waits for **you** to slide it (up to 2 minutes).
3. Retries the completion from inside the real page with the site's own `captcha_verify_param` and streams the answer back.

This mirrors how the user's own zAgentix project stays inside the rules: the page's own code satisfies its own checks, the human solves what a human must solve.

## The provider (models in ZCode's selector)

`proxy/zai-anthropic-proxy.mjs` is a local Anthropic Messages API (`POST /v1/messages`, streaming + tool use) at `http://127.0.0.1:8487`. It is registered in `~/.zcode/v2/config.json` as the **Chat Z.ai Free** provider (models `GLM-5.3-Flash`, `GLM-5.3`, `GLM-5.2`, priority top of the selector), listed in `provider_config.json` and `model-providers.json` (backups: `*.bak-chatzaibridge`). A LaunchAgent (`com.d.zai-anthropic-proxy`) keeps it running at login; logs at `~/.zcode/v2/logs/zai-anthropic-proxy.log`.

Every completion executes inside the real chat.z.ai page in Safari, so the browser comes forward whenever chat.z.ai demands its slide captcha (solve it once and the answer flows into ZCode). Requires Safari > Develop > Allow JavaScript from Apple Events (enabled 2026-10-25 via `defaults write com.apple.Safari AllowJavaScriptFromAppleEvents -bool true`; undo with `-bool false`). Tool calling is prompt-encoded and translated back to Anthropic `tool_use` blocks.

## Install (ZCode Desktop)

1. Plugin Marketplace > Add > Add Plugin Marketplace > paste `/Users/d/.zcode/workspace/default/plugins`
2. Personal > dev-default-b3eaece1 > chat-zai-bridge > Install
3. Restart the session so the MCP server loads.

## Try it

- New task: "Use the chat-zai-bridge zai_models tool to list the free GLM models" -> returns 15 models with the three guest-visible ones flagged.
- `/zai-ask Explain what a closure is in one paragraph` -> answer from chat.z.ai (Safari slide may pop once).
- "Ask chat.z.ai to review this regex: ..." -> agent calls `zai_ask` with your text.

## Configuration

- `ZAI_TOKEN` env or `~/.config/zai-bridge/token` - personal Bearer token (`localStorage.token` from a signed-in chat.z.ai page). Without it the bridge uses a cached guest token.
- `ZAI_BASE_URL`, `ZAI_FE_VERSION`, `ZAI_API_VERSION` - endpoint overrides for when chat.z.ai bumps versions.

## Files

- `mcp/zai-bridge.mjs` - stdio MCP server (Node >= 18, zero dependencies)
- `skills/chat-zai-bridge/SKILL.md` - usage guidance for the agent
- `commands/zai-ask.md` - the `/zai-ask` command

---

<p align="center">
  <a href="https://z.ai/subscribe?ic=R0K78RJKNW"><img alt="z.ai coding plans - 10% OFF coupon" src="https://img.shields.io/badge/z.ai%20coding%20plans-10%25%20OFF%20coupon-blueviolet" /></a>
  <a href="https://zcode.z.ai/invite/ALWM9JUA"><img alt="Try ZCode free" src="https://img.shields.io/badge/Try%20ZCode-free%20invite-0969da" /></a>
</p>
