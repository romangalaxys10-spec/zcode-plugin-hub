/**
 * Direct API callers for optional provider dispatch (OpenAI-compatible + Anthropic).
 * Session dispatch (the default) does not use this file.
 */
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
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": provider.anthropicVersion || "2023-06-01",
        },
        body: JSON.stringify({
          model: roleEnv.model,
          max_tokens: Number(provider.maxTokens || 4096),
          system: system || undefined,
          messages: [{ role: "user", content: userPrompt }],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Anthropic ${res.status}: ${body.slice(0, 300)}`);
      }
      const json = await res.json();
      const text =
        Array.isArray(json?.content)
          ? json.content.map((c) => c?.text || "").join("")
          : String(json?.content?.[0]?.text ?? "");
      return { text, ms: Date.now() - started, model: roleEnv.model };
    }

    // Default: OpenAI-compatible chat completions
    const url = baseURL.endsWith("/chat/completions") ? baseURL : `${baseURL}/chat/completions`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: roleEnv.model,
        messages: system ? [{ role: "system", content: system }, { role: "user", content: userPrompt }] : [{ role: "user", content: userPrompt }],
        stream: false,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`OpenAI-compatible ${res.status}: ${body.slice(0, 300)}`);
    }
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
