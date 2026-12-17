---
description: Ask Qwen, DeepSeek or Yandex Alice through the user's own web session
argument-hint: "[qwen|deepseek|alice] your question"
---

# /ask-web-ai

Pass the arguments to the `ask_web_ai` MCP tool.

If the first word is `qwen`, `deepseek` or `alice`, use that as `provider` and send the rest as `question`.
Otherwise send the whole text as `question` with `provider: auto`.

For Qwen coding / UX asks, set `mode` to `web_dev` or `agent` when the user asks for a review or a plan.

Show the answer to the user verbatim, prefixed with the provider and model that answered.
If the tool returns a login or captcha error, tell the user exactly what to do in which browser.
Do not add "as an AI" framing to the question.
