// Qwen (chat.qwen.ai) adapter.
//
// Path 1 — HTTP to the site's own Open WebUI-compatible API, using the user's
// localStorage.token. Works for /api/models always; /api/chat/completions is
// TLS/signature-gated on some networks and answers 504 to non-browser clients.
//
// Path 2 — real Safari tab: human-typed prompt, page-scraped answer. This is
// the path that actually looks like a person using chat.qwen.ai.
//
// Models, best first (live list 2026-11-14):
//   qwen4.0-max-preview  Qwen4-Max-Preview  (login required; flagship)
//   qwen3.8-max          Qwen3.8-Max        (guest OK)
//   qwen3.7-plus         Qwen3.7-Plus       (guest OK)
// On any model-level failure we fall to the next. Qwen4 is the one we want
// for code review, UX/UI and long agentic asks.

import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { sanitizeQuestion, limits, log, sleep, FIREFOX_UA } from './humanize.mjs';
import { applyApex } from './apex.mjs';
import { humanAsk, safariApiChat, ensureTab, qsa, waitReady, ensureEngine } from './safari.mjs';

const BASE = process.env.QWEN_BASE_URL || 'https://chat.qwen.ai';
const TOKEN_FILE = process.env.QWEN_TOKEN_FILE || join(homedir(), '.config', 'qwen-bridge', 'token');
const HOST = 'chat.qwen.ai';

export const QWEN_MODEL_CHAIN = [
  'qwen4.0-max-preview',
  'qwen3.8-max',
  'qwen3.7-plus',
];

export const QWEN_MODES = {
  ask: { chat_type: 't2t', feature: null },
  agent: { chat_type: 't2t', feature: 'Agent Mode' },
  web_dev: { chat_type: 'web_dev', feature: 'Web Dev' },
  research: { chat_type: 'deep_research', feature: 'Deep Research' },
  search: { chat_type: 'search', feature: 'Web search' },
  image: { chat_type: 't2i', feature: 'Create Image' },
  video: { chat_type: 't2v', feature: 'Create Video' },
};

export function userToken() {
  if (process.env.QWEN_TOKEN) return process.env.QWEN_TOKEN.trim();
  if (existsSync(TOKEN_FILE)) {
    const t = readFileSync(TOKEN_FILE, 'utf8').trim();
    if (t) return t;
  }
  return null;
}

export function saveToken(tok) {
  mkdirSync(join(homedir(), '.config', 'qwen-bridge'), { recursive: true });
  writeFileSync(TOKEN_FILE, String(tok).trim() + '\n', { mode: 0o600 });
}

let modelCache = null, modelCacheAt = 0;

export async function listModels(force = false) {
  if (!force && modelCache && Date.now() - modelCacheAt < 5 * 60_000) return modelCache;
  const tok = userToken();
  const headers = { 'User-Agent': FIREFOX_UA };
  if (tok) headers.Authorization = `Bearer ${tok}`;
  try {
    const r = await fetch(`${BASE}/api/models`, { headers, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    const list = (j && (j.data || j)) || [];
    modelCache = (Array.isArray(list) ? list : [])
      .filter((m) => m && m.id)
      .map((m) => ({
        id: m.id,
        name: m.name || m.id,
        visitor: !!(m.info && m.info.is_visitor_active),
        active: m.info ? m.info.is_active !== false : true,
        ctx: (m.info && m.info.meta && m.info.meta.max_context_length) || 131072,
        thinking: !!(m.info && m.info.meta && m.info.meta.capabilities && m.info.meta.capabilities.thinking),
        search: !!(m.info && m.info.meta && m.info.meta.capabilities && m.info.meta.capabilities.search),
        vision: !!(m.info && m.info.meta && m.info.meta.capabilities && m.info.meta.capabilities.vision),
        chat_types: (m.info && m.info.meta && m.info.meta.chat_type) || [],
      }));
    modelCacheAt = Date.now();
    return modelCache;
  } catch (e) {
    log('qwen listModels failed:', e.message);
    // Still return the known chain so callers can try Safari.
    return QWEN_MODEL_CHAIN.map((id) => ({ id, name: id, visitor: id !== 'qwen4.0-max-preview', active: true, ctx: 1000000, thinking: true, search: true, vision: true, chat_types: [] }));
  }
}

function pickChain(requested, models, { mode = 'ask' } = {}) {
  const ids = models.map((m) => m.id);
  if (requested && requested !== 'auto') {
    return [requested, ...QWEN_MODEL_CHAIN.filter((id) => id !== requested && (!ids.length || ids.includes(id)))];
  }
  // web_dev / agent / research pin Qwen4 first. It is the one that can
  // actually review code and interfaces; 3.8/3.7 are the fallback only.
  const preferred = ['qwen4.0-max-preview', ...QWEN_MODEL_CHAIN.filter((id) => id !== 'qwen4.0-max-preview')];
  const live = models.filter((m) => m.active).map((m) => m.id);
  const head = (mode === 'web_dev' || mode === 'agent' || mode === 'research') ? preferred : QWEN_MODEL_CHAIN;
  const chain = [
    ...head.filter((id) => live.includes(id)),
    ...live.filter((id) => !head.includes(id)),
    ...head.filter((id) => !live.includes(id)),
  ];
  return [...new Set(chain)];
}

async function httpChat(tok, { model, messages, mode, webSearch, think, timeoutMs }) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  const modeDef = QWEN_MODES[mode] || QWEN_MODES.ask;
  const body = {
    model,
    messages,
    stream: true,
    chat_id: randomUUID(),
  };
  // Best-effort feature flags. Unknown keys are ignored by the site; a 400
  // makes us retry without them.
  body.features = {
    web_search: !!(webSearch || mode === 'search' || mode === 'research'),
    thinking: !!think,
  };
  if (modeDef.chat_type && modeDef.chat_type !== 't2t') body.chat_type = modeDef.chat_type;
  if (mode === 'research') body.features.deep_research = true;
  if (mode === 'agent') body.features.agent_mode = true;
  try {
    const r = await fetch(`${BASE}/api/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok}`,
        'Content-Type': 'application/json',
        'User-Agent': FIREFOX_UA,
        Origin: BASE,
        Referer: BASE + '/',
      },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (!r.ok || !r.body) {
      let d = '';
      try { d = await r.text(); } catch {}
      return { error: { code: `HTTP_${r.status}`, detail: `chat.qwen.ai answered HTTP ${r.status} ${d.slice(0, 200)}`, status: r.status } };
    }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const acc = { answer: '', thinking: '', error: null };
    outer: for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop();
      for (let l of lines) {
        l = l.replace(/\r$/, '');
        if (!l.startsWith('data: ')) continue;
        const raw = l.slice(6);
        if (raw.trim() === '[DONE]') break outer;
        let j;
        try { j = JSON.parse(raw); } catch { continue; }
        const err = j.error || (j.data && j.data.error) || (j.choices && j.choices[0] && j.choices[0].error);
        if (err) { acc.error = err; break outer; }
        const d = (j.choices && j.choices[0] && j.choices[0].delta) || {};
        if (typeof d.content === 'string') acc.answer += d.content;
        else if (d.content && typeof d.content === 'object') {
          for (const p of [].concat(d.content)) {
            if (p.type === 'text') acc.answer += p.text || '';
            if (p.type === 'thinking' || p.type === 'reasoning') acc.thinking += p.thinking || p.text || '';
          }
        }
        if (d.reasoning_content) acc.thinking += d.reasoning_content;
      }
    }
    if (!acc.answer && !acc.thinking && !acc.error) {
      return { error: { code: 'EMPTY', detail: 'HTTP stream closed with no content (often the TLS gate — Safari path next)' } };
    }
    return acc;
  } catch (e) {
    return { error: { code: 'NETWORK', detail: String(e && e.message || e) } };
  } finally {
    clearTimeout(t);
  }
}

/** Click a feature pill in the composer toolbar, best-effort. */
async function safariClickFeature(feature) {
  if (!feature) return;
  await qsa(HOST, `
    const want = ${JSON.stringify(feature)}.toLowerCase();
    const b = [].slice.call(document.querySelectorAll('button,[role="button"],[aria-label],span'))
      .find((el) => ((el.innerText || el.getAttribute('aria-label') || '')).toLowerCase().includes(want));
    if (b) { b.click(); 'FEATURE' } else { 'NO_FEATURE' }
  `);
  await sleep(600);
}

/** Open the model picker and click the entry whose text starts with `model`'s display name. */
async function pickQwenModel(modelId) {
  const label = {
    'qwen4.0-max-preview': 'Qwen4-Max-Preview',
    'qwen3.8-max': 'Qwen3.8-Max',
    'qwen3.7-plus': 'Qwen3.7-Plus',
  }[modelId] || modelId;
  await qsa(HOST, `
    const t = document.querySelector('.mms-trigger') ||
      [].slice.call(document.querySelectorAll('button')).find((b) => /Models Qwen/i.test(b.getAttribute('aria-label') || ''));
    if (t) { t.click(); 'OPEN' } else { 'NO_TRIGGER' }
  `);
  await sleep(700);
  const r = await qsa(HOST, `
    const want = ${JSON.stringify(label)};
    const el = [].slice.call(document.querySelectorAll('[role="option"],[role="menuitem"],li,div,button'))
      .find((n) => (n.innerText || '').trim().startsWith(want));
    if (el) { el.click(); 'PICKED' } else { 'NO_ITEM' }
  `);
  await sleep(600);
  return r.out || r.err;
}

export async function askQwen(question, {
  model = 'auto',
  mode = 'ask',
  webSearch = false,
  think = false,
  timeoutMs = 240000,
  messages = null,
  newChat = true,
  prefer = 'auto', // auto | http | safari
  apex = 'auto',
} = {}) {
  const q = applyApex(sanitizeQuestion(question), apex);
  if (!q) return { error: { code: 'EMPTY_QUESTION', detail: 'question is required' } };
  await limits.qwen.take();

  const models = await listModels();
  const chain = pickChain(model, models, { mode });
  const modeDef = QWEN_MODES[mode] || QWEN_MODES.ask;
  const tok = userToken();

  const msgs = messages && Array.isArray(messages) && messages.length
    ? messages
    : [{ role: 'user', content: q }];

  // HTTP chat is TLS-gated (alibaba-ga 504 even with a valid token, verified
  // 2026-11-14). Only try it when the caller insists. Default is Safari-type.
  if (tok && prefer === 'http') {
    for (const m of chain) {
      const r = await httpChat(tok, {
        model: m, messages: msgs, mode, webSearch, think,
        timeoutMs: prefer === 'http' ? timeoutMs : 20000, // short: this path often 504s
      });
      if (!r.error && (r.answer || r.thinking)) {
        return { ...r, model: m, via: 'http' };
      }
      const code = r.error?.code || '';
      const retriable = ['HTTP_504', 'HTTP_403', 'HTTP_502', 'NETWORK', 'EMPTY', 'HTTP_503'].includes(code);
      log(`qwen http ${m} failed:`, code, r.error?.detail?.slice(0, 120));
      if (!retriable && code.startsWith('HTTP_4')) {
        // 401/404/422 for this model: try next model on HTTP once, then Safari.
        continue;
      }
      if (prefer === 'http') continue; // keep trying models on HTTP if that's all we have
      break; // fall to Safari
    }
  }

  // --- Safari: the human path ---
  const tab = await ensureTab(HOST, { visible: false });
  if (!tab.ok) {
    return { error: { code: 'SAFARI_TAB', detail: tab.err || 'could not open chat.qwen.ai in Safari' } };
  }
  await waitReady(HOST, tab.tabref, 12);
  await ensureEngine(HOST);

  // Session check + optional token bootstrap from the file.
  const st = await qsa(HOST, `(localStorage.getItem('token')||'').length + ':' + (/Log in|Sign up|Войти/i.test((document.body.innerText||'').slice(0,800))?1:0)`);
  let [tokLen, loggedOut] = String(st.out || '0:0').split(':').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 8 && (tokLen === 0 || loggedOut); i++) {
    await sleep(1500);
    const re = await qsa(HOST, `(localStorage.getItem('token')||'').length + ':' + (/Log in|Sign up|Войти/i.test((document.body.innerText||'').slice(0,800))?1:0)`);
    const rr = String(re.out || '0:0').split(':');
    tokLen = parseInt(rr[0], 10) || 0;
    loggedOut = rr[1] === '1';
  }
  if ((tokLen === 0 || loggedOut) && tok) {
    await qsa(HOST, `localStorage.setItem('token', ${JSON.stringify(tok)}); location.reload(); 'BOOT'`);
    await sleep(4000);
    await waitReady(HOST, tab.tabref, 15);
  }
  // Harvest the page token back into the file so HTTP works next time.
  const pageTok = await qsa(HOST, `localStorage.getItem('token')||''`);
  if (pageTok.ok && pageTok.out && pageTok.out.length > 40 && pageTok.out !== tok) {
    try { saveToken(pageTok.out); } catch {}
  }
  if (loggedOut && !pageTok.out) {
    await ensureTab(HOST, { visible: true });
    return {
      error: {
        code: 'QWEN_LOGIN',
        detail: 'chat.qwen.ai in Safari is not signed in. Sign in once in the Safari window that just came forward (Google / GitHub / Apple / email). Qwen4-Max-Preview needs a logged-in account; Qwen3.8-Max sometimes works as guest. The bridge handles everything after that.',
      },
    };
  }

  // Safari path: pick the model in the UI, type like a person, scrape the
  // assistant bubble. The in-page /api/chat/completions path 504s behind
  // alibaba-ga even from Safari (verified 2026-11-14), so we do not waste
  // the time budget on it first.
  for (const m of chain) {
    await pickQwenModel(m);
    await safariClickFeature(modeDef.feature);
    const r = await humanAsk(HOST, q, { timeoutMs, newChat, visible: false });
    if (!r.error && r.answer) return { ...r, model: m, via: 'safari-type' };
    log(`qwen safari-type ${m} failed:`, r.error?.code, r.error?.detail?.slice(0, 140));
    if (r.error?.code === 'CAPTCHA' || r.error?.code === 'QWEN_LOGIN') return r;
    // else next model in the chain
  }
  // In-page API is the backup if the composer breaks.
  for (const m of chain) {
    const payload = { model: m, messages: msgs, stream: true, chat_id: randomUUID() };
    if (modeDef.chat_type && modeDef.chat_type !== 't2t') payload.chat_type = modeDef.chat_type;
    payload.features = {
      web_search: !!(webSearch || mode === 'search' || mode === 'research'),
      thinking: !!think,
    };
    const r = await safariApiChat(HOST, payload, timeoutMs);
    if (!r.error && (r.answer || r.thinking)) return { ...r, model: m, via: 'safari-api' };
    log(`qwen safari-api ${m} failed:`, r.error?.code, r.error?.detail?.slice(0, 160));
  }
  return { error: { code: 'ALL_MODELS_FAILED', detail: 'Tried ' + chain.join(', ') + ' on Safari without an answer. See stderr for per-model reasons.' } };
}

export async function qwenStatus() {
  const tok = userToken();
  const models = await listModels(true);
  let httpOk = false;
  if (tok) {
    try {
      const r = await fetch(`${BASE}/api/models`, {
        headers: { Authorization: `Bearer ${tok}`, 'User-Agent': FIREFOX_UA },
        signal: AbortSignal.timeout(8000),
      });
      httpOk = r.ok;
    } catch { httpOk = false; }
  }
  return {
    provider: 'qwen',
    has_token: !!tok,
    token_file: TOKEN_FILE,
    http_ok: httpOk,
    models,
    preferred: QWEN_MODEL_CHAIN,
    safari: 'requires chat.qwen.ai signed in once in Safari; AppleScript JS from Apple Events on',
  };
}
