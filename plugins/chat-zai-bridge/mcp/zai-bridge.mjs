#!/usr/bin/env node
/* chat-zai-bridge MCP server: ZCode <-> chat.z.ai free GLM models.
 * Verified against chat.z.ai (2026-10-25):
 *   GET  /api/v1/auths/            -> guest JWT (no auth needed)
 *   GET  /api/models               -> model list for the current session
 *   GET  /api/config               -> default_models etc.
 *   POST /api/v2/chat/completions  -> SSE; gated by Aliyun slide captcha
 *                                     (error FRONTEND_CAPTCHA_REQUIRED) when the
 *                                     request does not come from the real page flow.
 * The captcha is solved by the HUMAN inside a real chat.z.ai page (Safari via
 * AppleScript): we inject the site's own captcha widget, the user slides it, we
 * take the site's captcha_verify_param and retry. No signature forgery, no
 * captcha automation. Unofficial; not affiliated with Z.ai. */
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const BASE = /^https:\/\//.test(process.env.ZAI_BASE_URL || '') ? process.env.ZAI_BASE_URL : 'https://chat.z.ai';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FE_VERSION = process.env.ZAI_FE_VERSION || 'prod-fe-1.1.115';
const CFG_DIR = process.env.ZAI_BRIDGE_HOME || join(homedir(), '.config', 'zai-bridge');
const TOKEN_FILE = join(CFG_DIR, 'token');
const GUEST_CACHE = join(CFG_DIR, 'guest-token.json');
const CAPTCHA_SCENE = { region: 'sgp', prefix: 'no8xfe', sceneId: 'didk33e0' };

const err = (m) => ({ content: [{ type: 'text', text: m }], isError: true });
const ok = (m) => ({ content: [{ type: 'text', text: m }] });

/* ---------- token ---------- */
function userToken() {
  if (process.env.ZAI_TOKEN) return { token: process.env.ZAI_TOKEN.trim(), source: 'env ZAI_TOKEN' };
  if (existsSync(TOKEN_FILE)) {
    const t = readFileSync(TOKEN_FILE, 'utf8').trim();
    if (t) return { token: t, source: TOKEN_FILE };
  }
  return null;
}
async function guestToken() {
  try {
    const c = JSON.parse(readFileSync(GUEST_CACHE, 'utf8'));
    if (c.token && Date.now() - c.at < 20 * 3600 * 1000) return { token: c.token, source: 'guest (cached)' };
  } catch {}
  const r = await fetch(`${BASE}/api/v1/auths/`, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`guest auth failed: HTTP ${r.status}`);
  const j = await r.json();
  if (!j.token) throw new Error('guest auth returned no token');
  mkdirSync(CFG_DIR, { recursive: true });
  writeFileSync(GUEST_CACHE, JSON.stringify({ token: j.token, at: Date.now() }));
  return { token: j.token, source: 'guest (fresh)' };
}
async function token() {
  const u = userToken();
  if (u) return u;
  return guestToken();
}

/* ---------- API ---------- */
function baseHeaders(tok) {
  return {
    Authorization: `Bearer ${tok}`,
    'User-Agent': UA,
    'Accept-Language': 'en-US',
    Origin: BASE,
    Referer: `${BASE}/`,
    'X-FE-Version': FE_VERSION,
    'X-Api-Version': process.env.ZAI_API_VERSION || '1.0.99',
  };
}
async function apiModels(tok) {
  const r = await fetch(`${BASE}/api/models`, { headers: baseHeaders(tok) });
  if (r.status === 401) throw Object.assign(new Error('token rejected (HTTP 401)'), { code: 'AUTH' });
  const j = await r.json();
  const list = (j && (j.data || j)) || [];
  return (Array.isArray(list) ? list : [])
    .filter((m) => m && m.id)
    .map((m) => {
      const meta = (m.info && m.info.meta) || {};
      const caps = meta.capabilities || {};
      return {
        id: m.id,
        name: m.name || m.id,
        hidden: !!meta.hidden,
        ctx: +((m.info && m.info.params && m.info.params.max_tokens) || 0) || null,
        vision: caps.vision === true,
        thinking: caps.think === true,
        skip_think: caps.skip_think === true,
      };
    });
}
function normalizeMessages(input) {
  if (Array.isArray(input)) {
    return input.map((m) => ({ role: String(m.role || 'user'), content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) }));
  }
  return [{ role: 'user', content: String(input || '') }];
}
async function readSSE(res, onEvent) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (let l of lines) {
      l = l.replace(/\r$/, '');
      if (!l.startsWith('data: ')) continue;
      let j;
      try { j = JSON.parse(l.slice(6)); } catch { continue; }
      if (onEvent(j) === 'stop') { try { reader.cancel(); } catch {} return; }
    }
  }
}
function streamOnce(res) {
  const acc = { answer: '', thinking: '', tools: 0, usage: null, error: null };
  return readSSE(res, (j) => {
    const d = (j && j.data) || {};
    const e = d.error || (d.data && d.data.error) || j.error || (j.data && j.data.error);
    if (e) { acc.error = e; return 'stop'; }
    if (d.phase === 'answer' && d.delta_content) acc.answer += d.delta_content;
    else if (d.phase === 'thinking' && d.delta_content) acc.thinking += d.delta_content;
    else if (d.phase === 'tool_call' && d.delta_name) acc.tools++;
    else if (d.phase === 'other' && d.usage) acc.usage = d.usage;
    if (d.phase === 'done' || d.done) return 'stop';
    return null;
  }).then(() => acc);
}
async function directChat(tok, { model, messages, thinking = false, web_search = false, timeoutMs = 120000 }) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const body = {
      chat_id: randomUUID(),
      model,
      messages,
      stream: true,
      features: { flags: [], preview_mode: false, web_search, auto_web_search: false, enable_thinking: !!thinking },
    };
    const r = await fetch(`${BASE}/api/v2/chat/completions`, {
      method: 'POST',
      headers: { ...baseHeaders(tok), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    if (!r.ok || !r.body) {
      let d = '';
      try { d = await r.text(); } catch {}
      return { error: { detail: `HTTP ${r.status}${d ? ': ' + d.slice(0, 300) : ''}`, code: r.status } };
    }
    return await streamOnce(r);
  } catch (e) {
    return { error: { detail: 'network: ' + (e && e.message || e), code: 'NETWORK' } };
  } finally { clearTimeout(t); }
}

/* ---------- Safari in-page captcha flow ---------- */
function osa(script) {
  const p = spawnSync('/usr/bin/osascript', ['-e', script], { timeout: 30000, encoding: 'utf8' });
  return { ok: p.status === 0, out: (p.stdout || '').trim(), err: (p.stderr || String(p.stdout || '')).trim() };
}
function safariTabReady() {
  const r = osa('tell application "Safari" to do JavaScript "1+1" in front document');
  return r.ok && r.out === '2' ? { ok: true } : { ok: false, why: r.err || 'Safari did not answer' };
}
function asStr(s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }
const ENSURE_TAB = `
tell application "Safari"
  if (count of windows) = 0 then make new document with properties {URL:"https://chat.z.ai/"}
  repeat with w in windows
    repeat with t in tabs of w
      if URL of t contains "chat.z.ai" then
        set current tab of w to t
        set index of w to 1
        return "FOUND"
      end if
    end repeat
  end repeat
  make new document with properties {URL:"https://chat.z.ai/"}
  return "NEW"
end tell`;
const PAGE_ENGINE = `
(async () => {
  const P = __PAYLOAD__;
  window.__zaibResult = undefined;
  const w = window;
  if (!w.__zaibCaptchaReady) {
    await new Promise((res, rej) => {
      if (w.initAliyunCaptcha) return res();
      const s = document.createElement('script');
      s.src = 'https://o.alicdn.com/captcha-frontend/aliyunCaptcha/AliyunCaptcha.js';
      s.onload = res; s.onerror = () => rej(new Error('captcha sdk load failed'));
      document.head.appendChild(s);
    });
    if (!document.getElementById('zai-captcha')) {
      const d = document.createElement('div'); d.id = 'zai-captcha'; d.style.display = 'none'; document.body.appendChild(d);
      const b = document.createElement('button'); b.id = 'zai-captcha-btn'; b.style.display = 'none'; document.body.appendChild(b);
    }
    await new Promise((res) => {
      w.initAliyunCaptcha({
        SceneId: '__SCENE__', region: '__REGION__', prefix: '__PREFIX__', mode: 'popup',
        element: '#zai-captcha', button: '#zai-captcha-btn',
        captchaLogoImg: 'https://z-cdn.chatglm.cn/z-ai/static/logo.svg',
        language: 'en', timeout: 30000, delayBeforeSuccess: false,
        success: (e) => { w.__zaibCaptchaParam = (e && (e.captchaVerifyParam || e)) || ''; if (w.__zaibCaptchaResolve) { w.__zaibCaptchaResolve(); w.__zaibCaptchaResolve = null; } res(); },
        fail: (e) => res(), onClose: () => res(), onError: () => res(),
        getInstance: (i) => { w.__zaibInstance = i; },
      });
    });
    w.__zaibCaptchaReady = true;
  }
  let cap = w.__zaibCaptchaParam || '';
  if (!cap) {
    const shown = new Promise((res) => { w.__zaibCaptchaResolve = res; });
    const old = w.__zaibCaptchaParam; w.__zaibCaptchaParam = '';
    if (w.__zaibInstance && w.__zaibInstance.show) { w.__zaibInstance.show(); }
    else if (w.__zaibInstance && w.__zaibInstance.refresh) { w.__zaibInstance.refresh(); document.getElementById('zai-captcha-btn').click(); }
    else { document.getElementById('zai-captcha-btn').click(); }
    const got = await Promise.race([shown.then(() => true), new Promise((r) => setTimeout(() => r(false), __CaptchaWaitMs__))]);
    cap = w.__zaibCaptchaParam || '';
    if (!got && !cap) { w.__zaibResult = JSON.stringify({ error: { code: 'CAPTCHA_TIMEOUT', detail: 'the slide was not completed in time' } }); return; }
    w.__zaibCaptchaResolve = null;
  }
  let tok = ''; try { tok = localStorage.getItem('token') || ''; } catch (e) {}
  const body = { chat_id: P.chat_id, model: P.model, messages: P.messages, stream: true,
    features: { flags: [], preview_mode: false, web_search: !!P.web_search, auto_web_search: false, enable_thinking: !!P.thinking } };
  if (cap) body.captcha_verify_param = cap;
  try {
    const r = await fetch('/api/v2/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', 'Accept-Language': 'en-US', 'X-FE-Version': '__FE__' },
      body: JSON.stringify(body),
    });
    if (!r.ok || !r.body) { w.__zaibResult = JSON.stringify({ error: { code: r.status, detail: 'HTTP ' + r.status } }); return; }
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    const acc = { answer: '', thinking: '', tools: 0, usage: null, error: null };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\\n'); buf = lines.pop();
      for (let l of lines) {
        l = l.replace(/\\r$/, '');
        if (l.indexOf('data: ') !== 0) continue;
        let j; try { j = JSON.parse(l.slice(6)); } catch (e) { continue; }
        const d = (j && j.data) || {};
        const e = d.error || (d.data && d.data.error) || j.error;
        if (e) { acc.error = e; break; }
        if (d.phase === 'answer' && d.delta_content) acc.answer += d.delta_content;
        else if (d.phase === 'thinking' && d.delta_content) acc.thinking += d.delta_content;
        else if (d.phase === 'tool_call' && d.delta_name) acc.tools++;
        else if (d.phase === 'other' && d.usage) acc.usage = d.usage;
        if (d.phase === 'done' || d.done) break;
      }
      if (acc.error) break;
    }
    w.__zaibResult = JSON.stringify(acc);
  } catch (e) { w.__zaibResult = JSON.stringify({ error: { code: 'PAGE', detail: String(e && e.message || e) } }); }
})();
`.replace(/^\n/, '');

async function safariChat(job) {
  const ready = safariTabReady();
  if (!ready.ok) return { error: { code: 'SAFARI_SETUP', detail: 'Safari AppleScript bridge not ready: ' + ready.why + '. In Safari enable Develop > Allow JavaScript from Apple Events, then approve the automation prompt.' } };
  const where = osa(ENSURE_TAB.replace(/\n/g, ' '));
  if (!where.ok) return { error: { code: 'SAFARI_TAB', detail: where.err || 'could not open chat.z.ai in Safari' } };
  for (let i = 0; i < 20; i++) {
    await new Promise((res) => setTimeout(res, 1000));
    const rs = osa('tell application "Safari" to do JavaScript "document.readyState" in front document');
    if (rs.out === 'complete') break;
  }
  const payload = JSON.stringify({ chat_id: job.chat_id, model: job.model, messages: job.messages, thinking: job.thinking, web_search: job.web_search });
  const js = PAGE_ENGINE
    .replace('__PAYLOAD__', `JSON.parse(atob(${JSON.stringify(Buffer.from(payload, 'utf8').toString('base64'))}))`)
    .replace('__SCENE__', CAPTCHA_SCENE.sceneId)
    .replace('__REGION__', CAPTCHA_SCENE.region)
    .replace('__PREFIX__', CAPTCHA_SCENE.prefix)
    .replace('__CaptchaWaitMs__', String(job.captchaWaitMs || 120000))
    .replace('__FE__', FE_VERSION);
  const script = `tell application "Safari" to do JavaScript ${asStr(js)} in front document`;
  const r = osa(script);
  if (!r.ok) return { error: { code: 'SAFARI_JS', detail: r.err || 'in-page engine failed to start' } };
  const deadline = Date.now() + (job.timeoutMs || 300000);
  while (Date.now() < deadline) {
    await new Promise((res) => setTimeout(res, 2000));
    const st = osa('tell application "Safari" to do JavaScript "(window.__zaibResult===undefined)?\'PENDING\':\'READY\'" in front document');
    if (st.out === 'READY') break;
    if (st.out !== 'PENDING') return { error: { code: 'SAFARI_POLL', detail: st.err || 'lost the bridge tab (did the page navigate away?)' } };
  }
  const len = osa('tell application "Safari" to do JavaScript "(window.__zaibResult||\'\').length" in front document');
  const n = parseInt(len.out, 10) || 0;
  if (!n) return { error: { code: 'SAFARI_TIMEOUT', detail: 'no result within the time budget' } };
  let s = '';
  for (let i = 0; i < n; i += 30000) {
    const c = osa(`tell application "Safari" to do JavaScript ${asStr(`(window.__zaibResult||'').slice(${i},${i + 30000})`)} in front document`);
    if (!c.ok) return { error: { code: 'SAFARI_READ', detail: c.err || 'could not read the result' } };
    s += c.out;
  }
  try { return JSON.parse(s); } catch { return { error: { code: 'SAFARI_PARSE', detail: 'result was not JSON: ' + s.slice(0, 200) } }; }
}

/* ---------- tools ---------- */
const TOOLS = [
  {
    name: 'zai_status',
    description: 'Check the chat.z.ai bridge: token source, reachable models count, site default model. Always safe to call; makes no completion request.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'zai_models',
    description: 'List the GLM models chat.z.ai currently offers this session (id, display name, context size, vision/thinking flags).',
    inputSchema: { type: 'object', properties: { refresh: { type: 'boolean', description: 'bypass the token cache' } }, additionalProperties: false },
  },
  {
    name: 'zai_ask',
    description: 'Chat completion against a free GLM model on chat.z.ai. Tries the direct API first; when chat.z.ai answers FRONTEND_CAPTCHA_REQUIRED it falls back to an in-page Safari bridge where the HUMAN completes the site\'s own slide captcha once, then the request is retried from inside the page. Returns the answer text (and thinking text when present).',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'the user message (or use messages)' },
        messages: { type: 'array', description: 'full OpenAI-style message array [{role, content}]', items: { type: 'object', properties: { role: { type: 'string' }, content: { type: 'string' } }, required: ['role', 'content'] } },
        model: { type: 'string', description: 'model id from zai_models; default = the site default (x-preview-l / GLM-5.3-Flash)' },
        thinking: { type: 'boolean', description: 'let the model think; returns the thinking text too' },
        web_search: { type: 'boolean', description: 'let chat.z.ai search the web for this answer' },
        no_browser: { type: 'boolean', description: 'never open the Safari captcha flow; fail with guidance instead' },
      },
      additionalProperties: false,
    },
  },
];

async function toolStatus() {
  const lines = [`chat.z.ai bridge @ ${BASE}`];
  const u = userToken();
  try {
    const { token: tok, source } = u || (await guestToken());
    const models = await apiModels(tok);
    const visible = models.filter((m) => !m.hidden);
    lines.push(`token: ${source}`, `models: ${models.length} total, ${visible.length} visible`, 'visible: ' + visible.map((m) => `${m.id} (${m.name})`).join(', '));
    try {
      const cfg = await (await fetch(`${BASE}/api/config`, { headers: baseHeaders(tok) })).json();
      if (cfg && cfg.default_models) lines.push(`site default: ${cfg.default_models}`);
    } catch {}
    lines.push('chat completions: gated by Aliyun slide captcha outside the real page; zai_ask falls back to the Safari in-page bridge (human slides once per demand).');
  } catch (e) {
    lines.push(`status: ${e.message}`);
  }
  return ok(lines.join('\n'));
}
async function toolModels(a) {
  try {
    const { token: tok, source } = (a && a.refresh && userToken()) || (await token());
    const models = await apiModels(tok);
    const fmt = (m) => `- ${m.id} | ${m.name} | ctx ${m.ctx || '?'}${m.vision ? ' | vision' : ''}${m.thinking ? ' | thinking' : ''}${m.hidden ? ' | hidden' : ''}`;
    return ok(`token: ${source}\n` + models.map(fmt).join('\n'));
  } catch (e) { return err('zai_models failed: ' + e.message); }
}
async function toolAsk(a) {
  const messages = normalizeMessages(a.messages || a.question);
  let { token: tok, source } = await token();
  let model = a.model;
  if (!model) {
    try { const cfg = await (await fetch(`${BASE}/api/config`, { headers: baseHeaders(tok) })).json(); model = (cfg && cfg.default_models) || 'x-preview-l'; } catch { model = 'x-preview-l'; }
  }
  let res = await directChat(tok, { model, messages, thinking: a.thinking, web_search: a.web_search });
  if (res.error && /FRONTEND_CAPTCHA_REQUIRED/i.test(JSON.stringify(res.error))) {
    if (a.no_browser) return err('chat.z.ai demanded its slide captcha and the browser flow is disabled. Open chat.z.ai in a browser, solve the puzzle once, and either retry later or enable the Safari flow (Develop > Allow JavaScript from Apple Events).');
    res = await safariChat({ model, messages, thinking: a.thinking, web_search: a.web_search, chat_id: randomUUID(), timeoutMs: 300000, captchaWaitMs: 120000 });
    if (res.error && res.error.code === 'SAFARI_SETUP') {
      return err('chat.z.ai demanded its slide captcha and the Safari in-page bridge is not ready:\n' + res.error.detail + '\n\nAlternatively put your own chat.z.ai token in ' + TOKEN_FILE + ' or env ZAI_TOKEN and retry (signed-in sessions may skip the captcha).');
    }
  }
  if (res.error && res.error.code === 'AUTH') {
    try { const g = await guestToken(); tok = g.token; res = await directChat(tok, { model, messages, thinking: a.thinking, web_search: a.web_search }); } catch {}
  }
  if (res.error) {
    const d = res.error.detail || JSON.stringify(res.error);
    return err(`chat.z.ai refused the completion (${model}): ${d}` + (/user level/i.test(d) ? '\nThat model is above this session\'s level. Call zai_models and pick a visible model.' : ''));
  }
  const parts = [];
  if (res.answer) parts.push(res.answer);
  if (res.thinking) parts.push('[thinking]\n' + res.thinking);
  if (res.tools) parts.push(`[chat.z.ai side-tools used: ${res.tools}]`);
  if (!parts.length) parts.push('(empty answer)');
  return ok(parts.join('\n\n'));
}

/* ---------- stdio JSON-RPC ---------- */
const write = (o) => process.stdout.write(JSON.stringify(o) + '\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  line = line.trim();
  if (!line) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined) return; // notification
  (async () => {
    if (msg.method === 'initialize') {
      return write({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: msg.params && msg.params.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'chat-zai-bridge', version: '0.1.0' } } });
    }
    if (msg.method === 'tools/list') return write({ jsonrpc: '2.0', id: msg.id, result: { tools: TOOLS } });
    if (msg.method === 'tools/call') {
      const { name, arguments: a } = msg.params || {};
      try {
        const r = name === 'zai_status' ? await toolStatus() : name === 'zai_models' ? await toolModels(a) : name === 'zai_ask' ? await toolAsk(a || {}) : err('unknown tool: ' + name);
        return write({ jsonrpc: '2.0', id: msg.id, result: r });
      } catch (e) {
        return write({ jsonrpc: '2.0', id: msg.id, result: err('tool crashed: ' + (e && e.stack || e)) });
      }
    }
    if (msg.method === 'ping') return write({ jsonrpc: '2.0', id: msg.id, result: {} });
    return write({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'method not found: ' + msg.method } });
  })();
});
process.stderr.write('[chat-zai-bridge] stdio server up\n');
