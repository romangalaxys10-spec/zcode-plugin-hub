/**
 * Direct API callers for optional provider dispatch (OpenAI-compatible + Anthropic).
 * Session dispatch (the default) does not use this file.
 */

const RETRY_DELAY_MS = 800;

function isRetryableStatus(status) {
  return status === 429 || (status >= 500 && status <= 599);
}

async function postJsonWithRetry(url, headers, body, controller, errorLabel) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { method: "POST", headers, body, signal: controller.signal });
    if (res.ok) return res;
    const text = await res.text().catch(() => "");
    if (!isRetryableStatus(res.status) || attempt >= 1) {
      throw new Error(`${errorLabel} ${res.status}: ${text.slice(0, 300)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
}

export async function callApi(cfg, roleEnv, userPrompt, { timeoutMs = 120000 } = {}) {
  const providers = cfg.providers || {};
  const provider = providers[roleEnv.provider];
  if (!provider) {
    throw new Error(`Provider not configured: ${roleEnv.provider}`);
  }
  const type = String(provider.type || "openai").toLowerCase();
  const apiKey = provider.apiKey
    ? String(provider.apiKey)
    : provider.apiKeyEnv
      ? process.env[provider.apiKeyEnv]
      : "";
  if (!apiKey) {
    throw new Error(
      `Provider ${roleEnv.provider} has no API key (set apiKey in config or ${provider.apiKeyEnv || "apiKeyEnv"}).`,
    );
  }
  const baseURL = String(provider.baseURL || "").replace(/\/+$/, "");
  if (!baseURL) throw new Error(`Provider ${roleEnv.provider} is missing baseURL`);

  const system = roleEnv.instructions || provider.system || "";
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    if (type === "anthropic") {
      const url = baseURL.endsWith("/messages") ? baseURL : `${baseURL}/messages`;
      const res = await postJsonWithRetry(
        url,
        {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": provider.anthropicVersion || "2023-06-01",
        },
        JSON.stringify({
          model: roleEnv.model,
          max_tokens: Number(provider.maxTokens || 4096),
          system: system || undefined,
          messages: [{ role: "user", content: userPrompt }],
        }),
        controller,
        "Anthropic",
      );
      const json = await res.json();
      const text =
        Array.isArray(json?.content)
          ? json.content.map((c) => c?.text || "").join("")
          : String(json?.content?.[0]?.text ?? "");
      return { text, ms: Date.now() - started, model: roleEnv.model };
    }

    // Default: OpenAI-compatible chat completions
    const url = baseURL.endsWith("/chat/completions") ? baseURL : `${baseURL}/chat/completions`;
    const payload = {
      model: roleEnv.model,
      messages: system
        ? [{ role: "system", content: system }, { role: "user", content: userPrompt }]
        : [{ role: "user", content: userPrompt }],
      stream: false,
    };
    if (provider.maxTokens) payload.max_tokens = Number(provider.maxTokens);
    const res = await postJsonWithRetry(
      url,
      {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      JSON.stringify(payload),
      controller,
      "OpenAI-compatible",
    );
    const json = await res.json();
    const text = json?.choices?.[0]?.message?.content ?? "";
    return { text: String(text), ms: Date.now() - started, model: json?.model || roleEnv.model };
  } finally {
    clearTimeout(timer);
  }
}

export async function pingProvider(cfg, name) {
  const provider = cfg.providers?.[name];
  if (!provider) throw new Error(`Unknown provider: ${name}`);
  const fakeRole = { provider: name, model: provider.pingModel || provider.models?.[0] || "ping" };
  // A tiny completion; providers that reject the ping model still prove auth + reachability.
  try {
    const r = await callApi(cfg, fakeRole, "ping", { timeoutMs: 15000 });
    return { ok: true, ms: r.ms, model: r.model };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
