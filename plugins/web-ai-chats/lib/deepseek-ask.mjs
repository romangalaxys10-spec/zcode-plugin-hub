// Thin wrapper around the vendored DeepSeek web client (proven lib from the
// earlier deepseek-ask project). Adds the humanize rate limiter and question
// sanitizer so all three providers behave the same way.

import { getToken, checkToken, forgetToken } from './deepseek/tokenstore.mjs';
import { ask as dsAsk } from './deepseek/api.mjs';
import { sanitizeQuestion, limits, log } from './humanize.mjs';
import { applyApex } from './apex.mjs';
import { humanAsk, ensureTab, qsa, waitReady, ensureEngine } from './safari.mjs';

const DS_HOST = 'chat.deepseek.com';

/** Safari path: the web UI is logged in even when the old /api/v0 token is not. */
async function askDeepseekSafari(q, { timeoutMs = 180000 } = {}) {
  await limits.deepseek.take();
  const tab = await ensureTab(DS_HOST, { visible: false });
  if (!tab.ok) return { error: { code: 'SAFARI_TAB', detail: tab.err || 'no tab' } };
  const ready = await waitReady(DS_HOST, tab.tabref, 10);
  if (!ready) return { error: { code: 'SAFARI_TIMEOUT', detail: 'chat.deepseek.com did not finish loading' } };
  const eng = await ensureEngine(DS_HOST);
  if (!eng.ok) return { error: { code: 'SAFARI_JS', detail: eng.why } };
  const r = await humanAsk(DS_HOST, q, { timeoutMs, newChat: true, visible: false });
  if (r.error) return r;
  return { content: r.answer, reasoning: '', finishReason: 'stop', via: 'safari-type', meta: {} };
}

export { forgetToken };

export async function askDeepseek(question, {
  think = false,
  search = false,
  timeoutMs = null,
  session = null,
  parent = null,
  apex = 'auto',
} = {}) {
  const q = applyApex(sanitizeQuestion(question), apex);
  if (!q) return { error: { code: 'EMPTY_QUESTION', detail: 'question is required' } };
  await limits.deepseek.take();
  const status = (msg) => log('deepseek:', msg);
  let token, source;
  try {
    ({ token, source } = await getToken({ onStatus: status }));
  } catch (e) {
    log('deepseek http token unavailable, trying Safari:', e.message);
    return askDeepseekSafari(q, { timeoutMs: timeoutMs ?? 180000 });
  }
  let result;
  try {
    result = await dsAsk(token, q, {
      think,
      search,
      timeoutMs: timeoutMs ?? (think ? 600_000 : 180_000),
      chatSessionId: session,
      parentMessageId: parent,
    });
  } catch (e) {
    log('deepseek http failed, trying Safari:', e.message);
    return askDeepseekSafari(q, { timeoutMs: timeoutMs ?? 180000 });
  }
  if (!result.content && !result.reasoning) {
    log('deepseek http empty, trying Safari');
    const s = await askDeepseekSafari(q, { timeoutMs: timeoutMs ?? 180000 });
    if (!s.error) return s;
  }
  if (!result.content && !result.reasoning) {
    return { error: { code: 'EMPTY', detail: `DeepSeek empty response (finish: ${result.finishReason})` } };
  }
  return { ...result, via: 'http-web-session', token_source: source };
}

export async function deepseekStatus() {
  const status = (msg) => log('deepseek:', msg);
  const { token, source } = await getToken({ onStatus: status });
  const check = await checkToken(token);
  if (check.ok) {
    const u = check.user ?? {};
    return {
      provider: 'deepseek',
      ok: true,
      source,
      user: u.email || u.username || u.id || 'known',
    };
  }
  return {
    provider: 'deepseek',
    ok: false,
    source,
    error: check.error,
    hint: 'Web UI login in Safari is enough — asks fall back to Safari typing when the /api/v0 token is rejected. For headless HTTP, log in at chat.deepseek.com in Firefox or set DEEPSEEK_TOKEN.',
  };
}
