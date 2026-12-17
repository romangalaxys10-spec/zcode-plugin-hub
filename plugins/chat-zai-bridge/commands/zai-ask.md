---
description: Ask chat.z.ai (free GLM) a one-shot question through the chat-zai-bridge MCP
argument-hint: "[question]"
---

Ask chat.z.ai the following question through the `zai_ask` MCP tool (chat-zai-bridge plugin). Pass the question verbatim as `question`, let the tool pick the default model, and do not set `no_browser` (if the site demands its slide captcha, the Safari flow will wait for me to solve it). Then show me the answer, and the thinking text if the tool returned one.

Question: $ARGUMENTS
