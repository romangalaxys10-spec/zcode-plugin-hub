#!/usr/bin/env node
// One-off: suggest bindings from a realistic ListModels dump (no network).
import { suggestBindings, parseListModels } from "../lib/pipeline.mjs";

const text = [
  "account:zai-individual-coding-plan/GLM-5.4 — Z.AI Individual Coding Plan; levels: low,high,max (default max)",
  "account:zai-individual-coding-plan/GLM-5.3 — Z.AI Individual Coding Plan; levels: low,high,max (default max)",
  "account:zai-individual-coding-plan/GLM-5.3-Flash — Z.AI Individual Coding Plan; levels: low,high,max (default max)",
  "account:zai-individual-coding-plan/GLM-5.3-FlashX-legal — Z.AI Individual Coding Plan; levels: low,high,max (default max)",
  "01239256-6c9c-48a7-85c7-747aef3f1cc0/Qwen3.8-27B — OpenAdapter; levels: disabled,enabled (default enabled)",
  "01239256-6c9c-48a7-85c7-747aef3f1cc0/free/glm-5-2 — OpenAdapter; levels: low,high,max (default max)",
  "01239256-6c9c-48a7-85c7-747aef3f1cc0/GPT-6-Luna — OpenAdapter; levels: disabled,enabled (default enabled)",
  "83cde5a0-a748-4b1a-bd3a-6e1c1d4bab7d/gpt-5.6-terra — GPT LIVE; levels: none,low,medium,high,xhigh,max (default max)",
  "83cde5a0-a748-4b1a-bd3a-6e1c1d4bab7d/gpt-5.6-luna — GPT LIVE; levels: none,low,medium,high,xhigh,max (default max)",
  "openrouter/anthropic/claude-opus-5.5 — OpenRouter; levels: low,medium,high,xhigh,max (default max)",
  "openrouter/anthropic/claude-sonnet-5.5 — OpenRouter; levels: low,medium,high,xhigh,max (default max)",
  "openrouter/x-ai/grok-4.7 — OpenRouter; levels: low,medium,high,xhigh (default xhigh)",
  "openrouter/z-ai/glm-5.3-flashx — OpenRouter; levels: low,high,max (default max)",
  "new-provider-9/gemini-4-hydrogen-high — Antigravity (AGY); levels: disabled,enabled (default enabled)",
  "new-provider-9/claude-sonnet-4-6 — Antigravity (AGY); levels: disabled,enabled (default enabled)",
  "new-provider-9/claude-opus-4-6-thinking — Antigravity (AGY); levels: disabled,enabled (default enabled)",
  "new-provider-9/gpt-oss-120b-medium — Antigravity (AGY); levels: disabled,enabled (default enabled)",
  "bigmodel-api-2/GLM-5.3-FlashX-legal — zCode Staff MAX Plab; levels: low,high,max (default max) [current]",
  "minimax/MiniMax-M4 — MiniMax; levels: low,medium,high,xhigh,max (default max)",
  "new-provider-10/Qwen3.6-35B-A3B-UD-Q4_K_XL — laptop gaming; levels: disabled,enabled (default enabled)",
].join("\n");

const parsed = parseListModels(text);
console.log("parsed", parsed.length);
console.log(JSON.stringify(suggestBindings(text), null, 2));
