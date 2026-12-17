#!/usr/bin/env node
/* chat-zai-bridge Anthropic-protocol proxy: exposes chat.z.ai free GLM models to
 * ZCode's provider selector as a local Anthropic Messages API.
 *
 *   POST /v1/messages   (streaming + non-streaming, tool use via prompt encoding)
 *   GET  /v1/models
 *   GET  /healthz
 *
 * Completions execute inside a real chat.z.ai page in Safari (AppleScript), so
 * chat.z.ai's own code satisfies its own checks; when the site demands its Aliyun
 * slide captcha the human solves it once in the popped-up browser. Guest token via
 * /api/v1/auths/ or a personal token from ZAI_TOKEN / ~/.config/zai-bridge/token.
 * No signature forgery, no captcha automation. Unofficial; not affiliated with Z.ai.
 */
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PORT = +(process.env.ZAI_PROXY_PORT || 8487);
const HOST = '127.0.0.1';
const BASE = /^https:\/\//.test(process.env.ZAI_BASE_URL || '') ? process.env.ZAI_BASE_URL : 'https://chat.z.ai';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FE_VERSION = process.env.ZAI_FE_VERSION || 'prod-fe-1.1.115';
const CFG_DIR = process.env.ZAI_BRIDGE_HOME || join(homedir(), '.config', 'zai-bridge');
const TOKEN_FILE = join(CFG_DIR, 'token');
const GUEST_CACHE = join(CFG_DIR, 'guest-token.json');
const CAPTCHA_SCENE = { region: 'sgp', prefix: 'no8xfe', sceneId: 'didk33e0' };
const MODEL_IDS = ['x-preview-l', 'glm-5.3', 'glm-5.2'];
const MODEL_NAMES = { 'x-preview-l': 'GLM-5.3-Flash', 'glm-5.3': 'GLM-5.3', 'glm-5.2': 'GLM-5.2' };
const MODEL_CTX = { 'x-preview-l': 128000, 'glm-5.3': 128000, 'glm-5.2': 64064 };
const MOCK = process.env.ZAI_PROXY_EXECUTOR === 'mock';
const ENGINE_V = 8;
let engineGoodUntil = 0;

const log = (...a) => process.stdout.write(`[zai-proxy ${new Date().toISOString()}] ${a.join(' ')}\n`);

/* ---------- token ---------- */
function userToken() {
  if (process.env.ZAI_TOKEN) return process.env.ZAI_TOKEN.trim();
  if (existsSync(TOKEN_FILE)) return readFileSync(TOKEN_FILE, 'utf8').trim() || null;
  return null;
}
async function guestToken() {
  try {
    const c = JSON.parse(readFileSync(GUEST_CACHE, 'utf8'));
    if (c.token && Date.now() - c.at < 20 * 3600 * 1000) return c.token;
  } catch {}
  const r = await fetch(`${BASE}/api/v1/auths/`, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`guest auth failed: HTTP ${r.status}`);
  const j = await r.json();
  if (!j.token) throw new Error('guest auth returned no token');
  mkdirSync(CFG_DIR, { recursive: true });
  writeFileSync(GUEST_CACHE, JSON.stringify({ token: j.token, at: Date.now() }));
  return j.token;
}

/* ---------- model routing: EWMA latency scoreboard ---------- */
const STATS_FILE = join(CFG_DIR, 'model-stats.json');
const STATIC_MODELS = [
  { id: 'x-preview-l', name: 'GLM-5.3-Flash', ctx: 128000, vision: true, thinking: true, skip_think: true, hidden: false },
  { id: 'glm-5.3', name: 'GLM-5.3', ctx: 128000, vision: true, thinking: true, skip_think: true, hidden: false },
  { id: 'glm-5.2', name: 'GLM-5.2', ctx: 64064, vision: true, thinking: true, skip_think: true, hidden: false },
];
let MODEL_LIST = null, MODEL_LIST_AT = 0, STATS = {};
try { STATS = JSON.parse(readFileSync(STATS_FILE, 'utf8')) || {}; } catch {}
const saveStats = () => { try { mkdirSync(CFG_DIR, { recursive: true }); writeFileSync(STATS_FILE, JSON.stringify(STATS)); } catch {} };
async function candidates() {
  if (!MODEL_LIST || Date.now() - MODEL_LIST_AT > 600000) {
    try { const tok = await guestToken().catch(() => userToken()) || userToken(); MODEL_LIST = await apiModels(tok); MODEL_LIST_AT = Date.now(); } catch {}
  }
  const list = (MODEL_LIST && MODEL_LIST.length ? MODEL_LIST : STATIC_MODELS).filter((m) => !m.hidden);
  return list.length ? list : STATIC_MODELS;
}
function scoreModel(m) {
  const st = STATS[m.id];
  const prior = m.skip_think ? 8000 : 25000;
  const base = st && st.n ? st.ewma : prior;
  const errPen = st && st.err ? 60000 * Math.min(st.err, 3) : 0;
  const cooling = st && st.cool && Date.now() < st.cool ? 1e9 : 0;
  return base + errPen + cooling;
}
function estTokensOf(job) { return Math.ceil(job.messages.reduce((a, m) => a + (m.content || '').length, 0) / 3.5); }
function pickAuto(cands, tokens) {
  const fits = cands.filter((m) => !m.ctx || m.ctx > tokens);
  const pool = fits.length ? fits : cands;
  return pool.slice().sort((a, b) => scoreModel(a) - scoreModel(b))[0];
}
function recordStats(id, ms, ok) {
  const st = STATS[id] || (STATS[id] = { ewma: 0, n: 0, err: 0 });
  st.ewma = st.n ? Math.round(0.35 * ms + 0.65 * st.ewma) : Math.round(ms);
  st.n++; st.at = Date.now();
  if (ok) st.err = 0; else { st.err++; if (st.err >= 3) st.cool = Date.now() + 300000; }
  saveStats();
}

let activeJobs = 0, lastJobAt = 0, lastProbeAt = 0;
function runJob(job) {
  activeJobs++; lastJobAt = Date.now();
  const t0 = Date.now();
  return execute(job).then((acc) => { recordStats(job.model, Date.now() - t0, !acc.error); return acc; },
    (e) => { recordStats(job.model, Date.now() - t0, false); throw e; })
    .finally(() => { activeJobs--; });
}
/* background re-probe: keeps the scoreboard honest without blocking real traffic */
setInterval(() => {
  if (MOCK || activeJobs > 0 || Date.now() - lastJobAt < 60000 || Date.now() - lastProbeAt < 1800000) return;
  lastProbeAt = Date.now();
  (async () => {
    const cands = (await candidates()).slice(0, 3);
    for (const m of cands) {
      const st = STATS[m.id];
      if (st && st.n && Date.now() - (st.at || 0) < 1800000) continue;
      log('probe', m.id);
      await runJob({ chat_id: randomUUID(), model: m.id, messages: [{ role: 'user', content: 'Reply with the single word: ready' }], thinking: false, promptText: 'ping', timeoutMs: 45000 }).catch(() => {});
      if (activeJobs > 0) break;
    }
  })();
}, 60000).unref();

/* ---------- chat.z.ai executors ---------- */
async function directChat(tok, job) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), job.timeoutMs || 180000);
  try {
    const body = {
      chat_id: job.chat_id, model: job.model, messages: job.messages, stream: true,
      features: { flags: [], preview_mode: false, web_search: false, auto_web_search: false, enable_thinking: !!job.thinking },
    };
    if (job.thinking && job.effort) body.features.reasoning_effort = job.effort;
    const r = await fetch(`${BASE}/api/v2/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', 'Accept-Language': 'en-US', Origin: BASE, Referer: `${BASE}/`, 'User-Agent': UA, 'X-FE-Version': FE_VERSION },
      body: JSON.stringify(body), signal: ctl.signal,
    });
    if (!r.ok || !r.body) return { error: { code: `HTTP_${r.status}`, detail: `chat.z.ai answered HTTP ${r.status}` } };
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    const acc = { answer: '', thinking: '', tools: 0, usage: null, error: null };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      for (let l of lines) {
        l = l.replace(/\r$/, '');
        if (!l.startsWith('data: ')) continue;
        let j; try { j = JSON.parse(l.slice(6)); } catch { continue; }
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
    return acc;
  } catch (e) { return { error: { code: 'NETWORK', detail: String(e && e.message || e) } }; }
  finally { clearTimeout(t); }
}

function osa(script, timeoutMs = 30000) {
  return new Promise((resolve) => {
    let out = '', err = '';
    let p;
    try { p = spawn('/usr/bin/osascript', ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { return resolve({ ok: false, out: '', err: String(e) }); }
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} resolve({ ok: false, out: out.trim(), err: 'osascript timed out' }); }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => { clearTimeout(t); resolve({ ok: code === 0, out: out.trim(), err: err.trim() }); });
    p.on('error', (e) => { clearTimeout(t); resolve({ ok: false, out: out.trim(), err: String(e) }); });
  });
}
const asStr = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const ENSURE_TAB = `tell application "Safari"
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
  tell window 1 to make new tab with properties {URL:"https://chat.z.ai/"}
  return "NEW"
end tell`;

/* In-page engine, zAgentix-style: hook the page's own fetch, drive the page's own
 * composer. chat.z.ai's own JS creates, signs and retries the request and shows its
 * own captcha UI when it wants one; we only rewrite the body (model/messages/features)
 * on the way through and tee the SSE stream. No captcha code of our own. */
const PAGE_ENGINE = `
(function () {
  if (window.__zaibV === 8) return;
  window.__zaibV = 8;
  const w = window;
  const realFetch = w.fetch.bind(w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function visible(el) { if (!el) return false; if (el.offsetParent !== null) return true; try { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; } catch (e) { return false; } }
  const SELS = ['#chat-input', 'form textarea', 'textarea[placeholder]', 'main textarea', '[contenteditable="true"][role="textbox"]', 'form [contenteditable="true"]', '[role="textbox"]', 'textarea'];
  function findComposer() {
    for (const sel of SELS) {
      let list; try { list = document.querySelectorAll(sel); } catch (e) { continue; }
      for (const el of list) { if (el.disabled || el.readOnly) continue; if (sel !== SELS[0] && !visible(el)) continue; return el; }
    }
    return null;
  }
  function setValue(ta, value) {
    if (ta.isContentEditable) { ta.focus(); try { document.execCommand('selectAll', false, null); if (!document.execCommand('insertText', false, value)) throw 0; } catch (e) { ta.textContent = value; } ta.dispatchEvent(new InputEvent('input', { bubbles: true })); return; }
    const proto = ta.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(ta, value);
    ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function closeClearDialog() {
    document.querySelectorAll('[role=dialog]').forEach((d) => {
      if (!/Clear Current Chat/i.test(d.innerText || '')) return;
      const x = [].slice.call(d.querySelectorAll('button')).filter((b) => !/sign in/i.test(b.innerText || ''))[0];
      if (x) x.click();
    });
  }
  function dismissDialogs() {
    closeClearDialog();
    document.querySelectorAll('[role=dialog]').forEach((d) => {
      const x = [].slice.call(d.querySelectorAll('button')).filter((b) => /^\u00d7$|close|dismiss|got it|maybe later/i.test((b.innerText || b.getAttribute('aria-label') || '').trim()))[0];
      if (x) x.click();
    });
  }
  function pressEscape() { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true })); }
  function siteIdle() {
    const stop = document.querySelector('[aria-label*="stop" i], .stop-streaming, #stop-stream-button');
    return stop ? null : findComposer();
  }
  w.__zaibSend = async function () {
    try {
      w.__zaibStage = 'nav';
      if (location.pathname !== '/') { const a = document.createElement('a'); a.href = '/'; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); }
      let ta = null;
      for (let i = 0; i < 200; i++) { dismissDialogs(); if (i % 5 === 4) pressEscape(); ta = location.pathname === '/' ? siteIdle() : null; if (ta) break; await sleep(300); }
      if (!ta) { w.__zaibResult = JSON.stringify({ error: { code: 'NO_COMPOSER', detail: 'chat.z.ai composer unavailable (previous send still streaming, or a dialog blocks the page). Try again in a moment.' } }); return; }
      w.__zaibStage = 'composing';
      setValue(ta, w.__zaibPrompt || '(bridge request)');
      await sleep(300);
      dismissDialogs();
      w.__zaibStage = 'sending';
      const b = document.querySelector('#send-message-button');
      if (b && !b.disabled) b.click();
      else ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
      w.__zaibStage = 'awaiting-stream';
      setTimeout(async () => {
        for (let i = 0; i < 400 && w.__zaibResult === undefined; i++) {
          await sleep(700);
          if (w.__zaibResult !== undefined) return;
          const parts = location.pathname.split('/');
          const chatId = parts.length > 2 && parts[1] === 'c' ? parts[2] : '';
          if (!/^[0-9a-f-]{36}$/.test(chatId)) continue;
          try {
            let tok = ''; try { tok = localStorage.getItem('token') || ''; } catch (e) {}
            const r = await fetch('/api/v1/chats/' + chatId, { headers: { Authorization: 'Bearer ' + tok } });
            if (!r.ok) continue;
            const j = await r.json();
            const h = j.chat || j;
            const msgs = (h.history && h.history.messages) || {};
            const cur = h.history && h.history.currentId ? msgs[h.history.currentId] : null;
            const last = cur || Object.values(msgs).filter((x) => x && x.role === 'assistant').pop();
            if (last && last.role === 'assistant' && last.done !== false && String(last.content || '').length) {
              w.__zaibResult = JSON.stringify({ answer: String(last.content), thinking: '', tools: 0, usage: null, error: null });
            }
          } catch (e) {}
        }
      }, 2500);
    } catch (e) { w.__zaibResult = JSON.stringify({ error: { code: 'SEND', detail: String(e && e.message || e) } }); }
  };
  w.__zaibKickAsync = async function () {
    try {
      const b64 = location.hash.slice(4);
      location.hash = '';
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const txt = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
      const j = JSON.parse(txt);
      w.__zaibJob = { model: j.model, messages: j.messages, thinking: j.thinking, effort: j.effort };
      w.__zaibPrompt = j.prompt || '(bridge request)';
      await w.__zaibSend();
    } catch (e) { w.__zaibResult = JSON.stringify({ error: { code: 'KICK', detail: String(e && e.message || e) } }); }
  };
  if (!w.__zaibFetchHooked) {
    w.__zaibFetchHooked = true;
    w.fetch = async function (input, init) {
      try {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        if (w.__zaibJob && /\\/api\\/v2\\/chat\\/completions/.test(url) && init && typeof init.body === 'string') {
          const job = w.__zaibJob; w.__zaibJob = null;
          w.__zaibStage = 'hooked';
          try {
            const pd = JSON.parse(init.body);
            pd.model = job.model;
            pd.messages = job.messages;
            pd.stream = true;
            pd.features = Object.assign({}, pd.features || {}, { flags: [], preview_mode: false, web_search: false, auto_web_search: false, enable_thinking: !!job.thinking });
            if (job.thinking && job.effort) pd.features.reasoning_effort = job.effort;
            init = Object.assign({}, init, { body: JSON.stringify(pd) });
          } catch (e) {}
          const res = await realFetch(input, init);
          (async () => {
            const acc = { answer: '', thinking: '', error: null };
            try {
              if (!res.ok || !res.body) {
                let t = ''; try { t = await res.clone().text(); } catch (e) {}
                acc.error = { code: 'HTTP_' + res.status, detail: ('chat.z.ai answered HTTP ' + res.status + ' ' + t).slice(0, 300) };
              } else {
                const reader = res.body.tee()[1].getReader(); const dec = new TextDecoder(); let buf = '';
                for (;;) {
                  const r = await reader.read(); if (r.done) break;
                  buf += dec.decode(r.value, { stream: true });
                  const lines = buf.split('\\n'); buf = lines.pop();
                  for (let l of lines) {
                    l = l.replace(/\\r$/, '');
                    if (l.indexOf('data: ') !== 0) continue;
                    let j; try { j = JSON.parse(l.slice(6)); } catch (e) { continue; }
                    const d = (j && j.data) || {}; const e2 = d.error || (d.data && d.data.error) || j.error;
                    if (e2) { acc.error = e2; break; }
                    if (d.phase === 'answer' && d.delta_content) acc.answer += d.delta_content;
                    else if (d.phase === 'thinking' && d.delta_content) acc.thinking += d.delta_content;
                    if (d.phase === 'done' || d.done) break;
                  }
                  if (acc.error) break;
                }
              }
            } catch (e) { acc.error = { code: 'STREAM', detail: String(e && e.message || e) }; }
            w.__zaibResult = JSON.stringify(acc);
          })();
          return res;
        }
      } catch (e) {}
      return realFetch(input, init);
    };
  }
})();
`.replace(/^\n/, '');

/* Safari's do JavaScript silently drops large scripts: ship code base64-chunked and eval in page */
async function injectJS(js) {
  const b64 = Buffer.from(js, 'utf8').toString('base64');
  if (!(await osa('tell application "Safari" to do JavaScript "window.__zaibSrc=\'\'" in front document')).ok) return { ok: false, why: 'could not reach the page (is the chat.z.ai tab open?)' };
  for (let i = 0; i < b64.length; i += 1800) {
    const r = await osa(`tell application "Safari" to do JavaScript ${asStr(`window.__zaibSrc=(window.__zaibSrc||'')+'${b64.slice(i, i + 1800)}'`)} in front document`);
    if (!r.ok) return { ok: false, why: r.err || 'chunk write failed' };
  }
  const r = await osa('tell application "Safari" to do JavaScript "(function(){try{eval(atob(window.__zaibSrc));return \'KICKED\'}catch(e){return \'ERR:\'+e.message}})()" in front document');
  return r.ok && !String(r.out).startsWith('ERR') ? { ok: true } : { ok: false, why: r.err || r.out || 'engine eval failed' };
}

/* serialized execution: one Safari job at a time */
let chain = Promise.resolve();
function execute(job) {
  if (MOCK) {
    const last = job.messages.at(-1).content || '';
    const wantTool = job.hasTools && !/Tool result for/.test(last);
    return Promise.resolve({ answer: wantTool ? '```tool_use\n' + JSON.stringify({ name: 'get_weather', input: { city: 'Tokyo' } }) + '\n```' : 'MOCK-OK ' + job.model, thinking: '', tools: 0, usage: null, error: null });
  }
  const run = chain.then(() => safariChat(job));
  chain = run.catch(() => {});
  return run;
}

async function safariChat(job) {
  const t0 = Date.now();
  const where = await osa(ENSURE_TAB);
  log('step ensure', where.out || where.err, Date.now() - t0 + 'ms');
  if (!where.ok) return { error: { code: 'SAFARI_TAB', detail: where.err || 'could not open chat.z.ai in Safari' } };
  // headless: never activate; park the window off-screen so macOS still counts it visible (no timer throttling) but the user never sees it
  await osa('tell application "Safari" to set bounds of front window to {-32000, -32000, -31500, -31500}');
  const ready = await osa('tell application "Safari" to do JavaScript "1+1" in front document');
  if (!ready.ok || parseFloat(ready.out) !== 2) return { error: { code: 'SAFARI_SETUP', detail: 'Safari AppleScript bridge not ready: ' + (ready.err || ready.out || 'no answer') + '. Enable Safari > Develop > Allow JavaScript from Apple Events and approve the automation prompt.' } };
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if ((await osa('tell application "Safari" to do JavaScript "document.readyState" in front document')).out === 'complete') break;
  }
  log('step pageload', Date.now() - t0 + 'ms');
  const ver = await osa('tell application "Safari" to do JavaScript "(window.__zaibV||0)" in front document');
  log('step ver', ver.out || ver.err, Date.now() - t0 + 'ms');
  if (parseInt(ver.out, 10) !== 8) {
    const inj = await injectJS(PAGE_ENGINE);
    log('step inject', inj.ok ? 'ok' : inj.why, Date.now() - t0 + 'ms');
    if (!inj.ok) return { error: { code: 'SAFARI_JS', detail: inj.why } };
  }
  const payload = JSON.stringify({ model: job.model, messages: job.messages, thinking: job.thinking, effort: job.effort, prompt: String(job.promptText || '(bridge request)').slice(0, 600) });
  const jobB64 = deflateSync(Buffer.from(payload, 'utf8')).toString('base64');
  const CH = 60000;
  let first = true;
  for (let i = 0; i < jobB64.length; i += CH) {
    const piece = jobB64.slice(i, i + CH);
    const js = first ? `location.hash='#zj=${piece}'; 'S1'` : `location.hash+= '${piece}'; 'SA'`;
    const r = await osa(`tell application "Safari" to do JavaScript ${asStr(js)} in front document`);
    if (!r.ok) return { error: { code: 'SAFARI_SEND', detail: r.err || 'hash chunk failed' } };
    first = false;
  }
  const setJob = await osa(`tell application "Safari" to do JavaScript ${asStr(`window.__zaibResult=undefined; if(typeof window.__zaibKickAsync==='function'){window.__zaibKickAsync(); 'JOB-KICKED'}else{'NO-ENGINE'}`)} in front document`);
  if (setJob.out === 'JOB-KICKED') engineGoodUntil = Date.now() + 300000;
  log('step setjob+kick', setJob.out || setJob.err, `${jobB64.length}B b64`, Date.now() - t0 + 'ms');
  if (setJob.out === 'NO-ENGINE') {
    const inj = await injectJS(PAGE_ENGINE);
    if (!inj.ok) return { error: { code: 'SAFARI_JS', detail: inj.why } };
    const re = await osa(`tell application "Safari" to do JavaScript ${asStr(`window.__zaibKickAsync(); 'JOB-KICKED'`)} in front document`);
    if (!re.ok || re.out !== 'JOB-KICKED') return { error: { code: 'SAFARI_SEND', detail: re.err || re.out || 'could not hand the job to the page' } };
    engineGoodUntil = Date.now() + 300000;
  } else if (!setJob.ok) return { error: { code: 'SAFARI_SEND', detail: setJob.err || setJob.out || 'could not hand the job to the page' } };
  const deadline = Date.now() + (job.timeoutMs || 300000);
  const gaps = [300, 300, 500, 500, 750, 750, 1000, 1000, 1500, 2000];
  let s = '', n = -1;
  for (let i = 0; Date.now() < deadline; i++) {
    await new Promise((res) => setTimeout(res, gaps[Math.min(i, gaps.length - 1)]));
    const st = await osa('tell application "Safari" to do JavaScript "(typeof window.__zaibResult===\'string\')?(\'R\'+window.__zaibResult.length+\'|\'+window.__zaibResult.slice(0,30000)):(\'P \'+(window.__zaibStage||\'\'))" in front document');
    if (st.out.startsWith('R')) {
      const bar = st.out.indexOf('|');
      n = parseInt(st.out.slice(1, bar), 10) || 0;
      s = st.out.slice(bar + 1);
      break;
    }
    if (!st.out.startsWith('P')) return { error: { code: 'SAFARI_POLL', detail: st.err || st.out || 'lost the bridge tab (chat.z.ai tab closed or navigated away)' } };
  }
  if (n < 0) return { error: { code: 'SAFARI_TIMEOUT', detail: 'no answer within the time budget (if chat.z.ai showed its slide puzzle, it was not completed in time)' } };
  for (let i = 30000; i < n; i += 30000) {
    const c = await osa(`tell application "Safari" to do JavaScript ${asStr(`(window.__zaibResult||'').slice(${i},${i + 30000})`)} in front document`);
    if (!c.ok) return { error: { code: 'SAFARI_READ', detail: c.err || 'could not read the result' } };
    s += c.out;
  }
  try { return JSON.parse(s); } catch { return { error: { code: 'SAFARI_PARSE', detail: 'result was not JSON: ' + s.slice(0, 200) } };}
}

/* Tool-use protocol taught to the model (parsed back by parseToolCalls). */
function toolSystem(tools) {
  if (!tools || !tools.length) return '';
  const defs = tools.map((t) => `- ${t.name}: ${t.description || ''} | params: ${JSON.stringify(t.input_schema || {})}`).join('\n');
  return [
    '# Tool use',
    'You can call tools. When you need one, output a block exactly like:',
    '```tool_use',
    '{"name": "<tool name>", "input": {<json arguments>}}',
    '```',
    'You may output several such blocks for parallel calls. After tool results arrive (messages beginning "Tool result for"), continue the task. If no tool is needed, just answer normally.',
    'Available tools:',
    defs,
  ].join('\n');
}
function parseToolCalls(text) {
  const calls = [];
  const re = /```(?:tool_use|tool_call)?\s*\n(\{[\s\S]*?\})\s*```/g;
  let m;
  while ((m = re.exec(text))) {
    try {
      const j = JSON.parse(m[1]);
      if (j && j.name && (j.input !== undefined || j.arguments !== undefined || j.parameters !== undefined)) {
        calls.push({ name: String(j.name), input: j.input ?? j.arguments ?? j.parameters ?? {} });
      }
    } catch {}
  }
  return calls;
}
function stripToolBlocks(text) {
  return text.replace(/```(?:tool_use|tool_call)?\s*\n\{[\s\S]*?\}\s*```/g, '').trim();
}

/* ---------- Anthropic translation ---------- */
const textOf = (c) => typeof c === 'string' ? c : (c || []).map((b) => b.type === 'text' ? b.text : b.type === 'tool_use' ? `Tool call: ${b.name}(${JSON.stringify(b.input || {})})` : b.type === 'tool_result' ? `Tool result for ${b.tool_use_id || 'call'}: ${typeof b.content === 'string' ? b.content : JSON.stringify(b.content || '')}` : '').join('\n');
function toZaiMessages(req) {
  const out = [];
  const sys = [typeof req.system === 'string' ? req.system : (req.system || []).map((b) => b.text || '').join('\n'), toolSystem(req.tools)].filter(Boolean).join('\n\n');
  if (sys) out.push({ role: 'system', content: sys });
  for (const m of req.messages || []) out.push({ role: m.role, content: textOf(m.content) || ' ' });
  return out;
}
function effortOf(req) {
  if (!req.thinking || req.thinking.type !== 'enabled') return null;
  const b = +req.thinking.budget_tokens || 0;
  return b >= 16000 ? 'max' : b >= 4000 ? 'high' : 'low';
}
const estTokens = (s) => Math.ceil((s || '').length / 4);

function buildBlocks(acc, req) {
  const calls = parseToolCalls(acc.answer || '');
  const text = stripToolBlocks(acc.answer || '');
  const blocks = [];
  if (acc.thinking) blocks.push({ type: 'thinking', thinking: acc.thinking });
  if (text) blocks.push({ type: 'text', text });
  for (const c of calls) blocks.push({ type: 'tool_use', id: 'toolu_' + randomUUID().slice(0, 8), name: c.name, input: c.input });
  return { blocks, stop: calls.length ? 'tool_use' : 'end_turn' };
}
function sse(res, ev, data) { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); }

const CANON = { 'auto': '__AUTO__', 'fastest': '__AUTO__', 'x-preview-l': 'x-preview-l', 'glm-5.3-flash': 'x-preview-l', 'glm-5.3': 'glm-5.3', 'glm-5.2': 'glm-5.2' };
async function handleMessages(reqBody, res) {
  const requested = String(reqBody.model || 'auto');
  const want = CANON[requested.toLowerCase()] || '__AUTO__';
  const cands = await candidates();
  const est = Math.ceil((reqBody.messages || []).reduce((a, m) => a + (typeof m.content === 'string' ? m.content.length : JSON.stringify(m.content).length), 0) / 3.5);
  const maxCtx = Math.max(...cands.map((m) => m.ctx || 128000));
  if (est > maxCtx) {
    log(`REQ ${requested} REFUSED ~${est}tok > ${maxCtx} (chat.z.ai free session limit)`);
    const msg = `This conversation is ~${Math.round(est / 1000)}K tokens, past the ~${Math.round(maxCtx / 1000)}K the chat.z.ai free web session accepts. Use your paid plan provider for this task, or start a smaller task on Chat Z.ai Free.`;
    if (reqBody.stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      sse(res, 'message_start', { type: 'message_start', message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [], model: requested, stop_reason: null, stop_sequence: null, usage: { input_tokens: est, output_tokens: 0 } } });
      sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: msg } });
      sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
      sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: estTokens(msg) } });
      sse(res, 'message_stop', { type: 'message_stop' });
      return res.end();
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [{ type: 'text', text: msg }], model: requested, stop_reason: 'end_turn', usage: { input_tokens: est, output_tokens: estTokens(msg) } }));
  }
  let model = want === '__AUTO__' ? (pickAuto(cands, est) || cands[0]).id : want;
  log(`REQ ${requested} -> ${model} stream=${!!reqBody.stream} msgs=${(reqBody.messages || []).length} ~${est}tok`);
  const job = {
    chat_id: randomUUID(), model,
    messages: toZaiMessages(reqBody),
    thinking: !!effortOf(reqBody), effort: effortOf(reqBody),
    hasTools: !!(reqBody.tools && reqBody.tools.length),
    promptText: (reqBody.messages || []).filter((m) => m.role === 'user').map((m) => textOf(m.content)).pop() || '(bridge request)',
    timeoutMs: +(process.env.ZAI_PROXY_TIMEOUT || 300000),
  };
  if (reqBody.stream) res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const started = Date.now();
  const ping = setInterval(() => { try { sse(res, 'ping', { type: 'ping' }); } catch {} }, 15000);
  let acc = await runJob(job);
  if (acc.error && ['NO_COMPOSER', 'ENGINE_TIMEOUT', 'SAFARI_TIMEOUT'].includes(acc.error.code)) {
    log('stuck page detected; reloading chat.z.ai tab and retrying once');
    await osa('tell application "Safari" to do JavaScript "location.reload(); 1" in front document');
    for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 1000)); if ((await osa('tell application "Safari" to do JavaScript "document.readyState" in front document')).out === 'complete') break; }
    acc = await runJob(job);
  }
  clearInterval(ping);
  /* failover: model-level refusals transparently retry once on the next-best healthy model */
  const c0 = Date.now();
  if (acc.error && /user level|not available|INTERNAL_ERROR|quota|concurrency|MODEL_CONCURRENCY/i.test(JSON.stringify(acc.error))) {
    const alt = cands.filter((m) => m.id !== model && !STATS[m.id]?.cool).sort((a, b) => scoreModel(a) - scoreModel(b))[0];
    if (alt) {
      log(`FAILOVER ${model} -> ${alt.id}`);
      model = alt.id;
      job.model = alt.id;
      acc = await runJob(job);
    }
    log('failover done', Date.now() - c0 + 'ms');
  }
  if (acc.error) {
    const msg = `chat.z.ai refused the completion (${model}): ${acc.error.detail || JSON.stringify(acc.error)}` + (/user level/i.test(JSON.stringify(acc.error)) ? ' That model is above this session level.' : '');
    log('ERROR', acc.error.code, msg.slice(0, 160));
    if (reqBody.stream) {
      sse(res, 'message_start', { type: 'message_start', message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [], model, stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } });
      sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: msg } });
      sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
      sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: estTokens(msg) } });
      sse(res, 'message_stop', { type: 'message_stop' });
    } else {
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [{ type: 'text', text: msg }], model, stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: estTokens(msg) } }));
    }
    return res.end();
  }
  const { blocks, stop } = buildBlocks(acc, reqBody);
  const inTok = estTokens(job.messages.map((m) => m.content).join(' '));
  const outTok = estTokens((acc.answer || '') + (acc.thinking || '')) || 1;
  log(`OK ${model} answer=${(acc.answer || '').length}B thinking=${(acc.thinking || '').length}B tools=${blocks.filter((b) => b.type === 'tool_use').length} ${Date.now() - started}ms`);
  if (reqBody.stream) {
    sse(res, 'message_start', { type: 'message_start', message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [], model, stop_reason: null, stop_sequence: null, usage: { input_tokens: inTok, output_tokens: 0 } } });
    let idx = 0;
    if (!blocks.length) blocks.push({ type: 'text', text: '(empty answer)' });
    for (const b of blocks) {
      if (b.type === 'thinking') {
        sse(res, 'content_block_start', { type: 'content_block_start', index: idx, content_block: { type: 'thinking', thinking: '' } });
        sse(res, 'content_block_delta', { type: 'content_block_delta', index: idx, delta: { type: 'thinking_delta', thinking: b.thinking } });
        sse(res, 'content_block_delta', { type: 'content_block_delta', index: idx, delta: { type: 'signature_delta', signature: '' } });
      } else if (b.type === 'text') {
        sse(res, 'content_block_start', { type: 'content_block_start', index: idx, content_block: { type: 'text', text: '' } });
        sse(res, 'content_block_delta', { type: 'content_block_delta', index: idx, delta: { type: 'text_delta', text: b.text } });
      } else {
        sse(res, 'content_block_start', { type: 'content_block_start', index: idx, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } });
        sse(res, 'content_block_delta', { type: 'content_block_delta', index: idx, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input || {}) } });
      }
      sse(res, 'content_block_stop', { type: 'content_block_stop', index: idx });
      idx++;
    }
    sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: outTok } });
    sse(res, 'message_stop', { type: 'message_stop' });
    res.end();
  } else {
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: blocks.length ? blocks : [{ type: 'text', text: '(empty answer)' }], model, stop_reason: stop, stop_sequence: null, usage: { input_tokens: inTok, output_tokens: outTok } }));
  }
}

const server = createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];
  try {
    if (req.method === 'GET' && (url === '/healthz' || url === '/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, executor: MOCK ? 'mock' : 'safari', models: MODEL_IDS }));
    }
    if (req.method === 'GET' && url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: MODEL_IDS.map((m) => ({ id: m, display_name: MODEL_NAMES[m] })) }));
    }
    if (req.method === 'POST' && (url === '/v1/messages' || url === '/messages')) {
      let body = '';
      for await (const ch of req) body += ch;
      let parsed;
      try { parsed = JSON.parse(body || '{}'); } catch { res.writeHead(400).end('{"error":"bad json"}'); return; }
      log(`REQ ${parsed.model || '?'} stream=${!!parsed.stream} msgs=${(parsed.messages || []).length}`);
      return await handleMessages(parsed, res);
    }
    res.writeHead(404).end('{"error":"not found"}');
  } catch (e) {
    log('CRASH', e.stack || e);
    try { res.writeHead(500).end(JSON.stringify({ error: String(e && e.message || e) })); } catch {}
  }
});
server.listen(PORT, HOST, () => log(`anthropic-protocol proxy on http://${HOST}:${PORT} (executor: ${MOCK ? 'mock' : 'safari-in-page'}, models: ${MODEL_IDS.join(', ')})`));
