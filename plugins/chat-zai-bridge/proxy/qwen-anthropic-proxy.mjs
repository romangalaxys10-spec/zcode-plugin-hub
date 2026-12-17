#!/usr/bin/env node
/* Qwen (chat.qwen.ai, Open WebUI) -> Anthropic Messages provider for ZCode.
 * POST /v1/messages -> POST https://chat.qwen.ai/api/chat/completions (SSE).
 * Token: env QWEN_TOKEN or ~/.config/qwen-bridge/token (localStorage.token from
 * a signed-in chat.qwen.ai browser session; the proxy auto-refreshes nothing —
 * Qwen sessions are long-lived JWTs, re-export if it expires). */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const PORT = +(process.env.QWEN_PROXY_PORT || 8490);
const BASE = /^https:\/\//.test(process.env.QWEN_BASE_URL || '') ? process.env.QWEN_BASE_URL : 'https://chat.qwen.ai';
const TOKEN_FILE = process.env.QWEN_TOKEN_FILE || join(homedir(), '.config', 'qwen-bridge', 'token');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MOCK = process.env.QWEN_PROXY_EXECUTOR === 'mock';
const FALLBACK_MODELS = [
  { id: 'qwen3.8-max', name: 'Qwen3.8-Max', ctx: 262144 },
  { id: 'qwen3-max', name: 'Qwen3-Max', ctx: 262144 },
  { id: 'qwen3-coder-plus', name: 'Qwen3-Coder-Plus', ctx: 262144 },
  { id: 'qwen-max', name: 'Qwen-Max', ctx: 131072 },
  { id: 'qwen-plus', name: 'Qwen-Plus', ctx: 131072 },
  { id: 'qwen-turbo', name: 'Qwen-Turbo', ctx: 131072 },
  { id: 'qwen3-vl-max', name: 'Qwen3-VL-Max', ctx: 131072 },
];
const log = (...a) => process.stdout.write(`[qwen-proxy ${new Date().toISOString()}] ${a.join(' ')}\n`);

const userToken = () => (process.env.QWEN_TOKEN ? process.env.QWEN_TOKEN.trim() : existsSync(TOKEN_FILE) ? readFileSync(TOKEN_FILE, 'utf8').trim() || null : null);
let MODEL_LIST = null, MODEL_LIST_AT = 0;
const textOf = (c) => typeof c === 'string' ? c : (c || []).map((b) => b.type === 'text' ? b.text : b.type === 'tool_use' ? `Tool call: ${b.name}(${JSON.stringify(b.input || {})})` : b.type === 'tool_result' ? `Tool result: ${typeof b.content === 'string' ? b.content : JSON.stringify(b.content || '')}` : '').join('\n');
const estTokens = (s) => Math.ceil((s || '').length / 4);
function sse(res, ev, data) { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); }

async function apiModels(tok) {
  const r = await fetch(`${BASE}/api/models`, { headers: { Authorization: `Bearer ${tok}`, 'User-Agent': UA } });
  if (!r.ok) return null;
  const j = await r.json();
  const list = (j && (j.data || j)) || [];
  return (Array.isArray(list) ? list : []).filter((m) => m && m.id).map((m) => ({ id: m.id, name: m.name || m.id, ctx: +((m.info && m.info.params && m.info.params.max_tokens) || 0) || 131072 }));
}
async function qwenChat(tok, { model, messages, timeoutMs = 300000 }) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`${BASE}/api/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ model, messages, stream: true, chat_id: randomUUID() }),
      signal: ctl.signal,
    });
    if (!r.ok || !r.body) { let d = ''; try { d = await r.text(); } catch {} return { error: { code: `HTTP_${r.status}`, detail: `chat.qwen.ai answered HTTP ${r.status} ${d.slice(0, 200)}` } }; }
    const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
    const acc = { answer: '', thinking: '', error: null };
    outer: for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n'); buf = lines.pop();
      for (let l of lines) {
        l = l.replace(/\r$/, '');
        if (!l.startsWith('data: ')) continue;
        const raw = l.slice(6);
        if (raw.trim() === '[DONE]') break outer;
        let j; try { j = JSON.parse(raw); } catch { continue; }
        const err = j.error || (j.data && j.data.error) || (j.choices && j.choices[0] && j.choices[0].error);
        if (err) { acc.error = err; break outer; }
        const d = (j.choices && j.choices[0] && j.choices[0].delta) || {};
        if (typeof d.content === 'string') acc.answer += d.content;
        else if (d.content && typeof d.content === 'object') { for (const p of [].concat(d.content)) { if (p.type === 'text') acc.answer += p.text || ''; if (p.type === 'thinking' || p.type === 'reasoning') acc.thinking += p.thinking || p.text || ''; } }
        if (d.reasoning_content) acc.thinking += d.reasoning_content;
        if (j.data && j.data.phase === 'answer' && j.data.delta_content) acc.answer += j.data.delta_content; // z.ai-style fallback
      }
    }
    return acc;
  } catch (e) { return { error: { code: 'NETWORK', detail: String(e && e.message || e) } }; }
  finally { clearTimeout(t); }
}


/* ---------- Safari in-page bridge (the gateway 504s headless TLS on the chat path) ----------
 * zAgentix model: hook the page's own fetch, drive the page's own composer, capture via
 * hook tee OR the Open WebUI chat-storage API. The session is bootstrapped into Safari by
 * writing localStorage.token from the configured token.
 *
 * Concurrency: every job and every engine injection runs its chunk-write loops on the
 * same shared in-page buffers (window.__qwbSrc, localStorage.__qwbJobB64). Two parallel
 * requests interleave those loops and corrupt the base64 (observed 2026-10-26: two
 * stuck-page retries raced, atob() failed with "invalid characters"). Serialize the
 * whole Safari bridge with a promise mutex — at most one request drives the tab. */
let safariQueue = Promise.resolve();
function safariQwenChatLocked(job) {
  const run = safariQueue.then(() => safariQwenChat(job));
  safariQueue = run.then(() => {}, () => {});
  return run;
}
// atomic find-and-exec: locate the chat.qwen.ai tab and run JS in ONE AppleScript
// invocation - indices resolved and used in the same event (stale-index race fix).
function qsa(js, timeoutMs = 30000) {
  const esc = String(js).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const script = [
    'tell application "Safari"',
    '  if (count of windows) = 0 then make new document with properties {URL:"https://chat.qwen.ai/"}',
    '  repeat with wi from 1 to count of windows',
    '    repeat with ti from 1 to count of tabs of window wi',
    '      if URL of tab ti of window wi contains "chat.qwen.ai" then',
    '        return do JavaScript "' + esc + '" in tab ti of window wi',
    '      end if',
    '    end repeat',
    '  end repeat',
    '  tell window 1 to make new tab with properties {URL:"https://chat.qwen.ai/"}',
    '  delay 1',
    '  repeat with wi from 1 to count of windows',
    '    repeat with ti from 1 to count of tabs of window wi',
    '      if URL of tab ti of window wi contains "chat.qwen.ai" then',
    '        return do JavaScript "' + esc + '" in tab ti of window wi',
    '      end if',
    '    end repeat',
    '  end repeat',
    '  error "no chat.qwen.ai tab"',
    'end tell',
  ].join('\n');
  return new Promise((resolve) => {
    let out = '', err = '';
    let pr;
    try { pr = spawn('/usr/bin/osascript', ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { return resolve({ ok: false, out: '', err: String(e) }); }
    const t = setTimeout(() => { try { pr.kill('SIGKILL'); } catch (e2) {} resolve({ ok: false, out: out.trim(), err: 'osascript timed out' }); }, timeoutMs);
    pr.stdout.on('data', (d) => { out += d; });
    pr.stderr.on('data', (d) => { err += d; });
    pr.on('close', (code) => { clearTimeout(t); resolve({ ok: code === 0, out: out.trim(), err: err.trim() }); });
    pr.on('error', (e) => { clearTimeout(t); resolve({ ok: false, out: out.trim(), err: String(e) }); });
  });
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
const asStr = (s2) => '"' + String(s2).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const QWEN_ENGINE_V = 1003;
let QWEN_TABREF = 'front document';
let qwenEngineGoodUntil = 0;
const QWEN_ENSURE_TAB = `
tell application "Safari"
  if (count of windows) = 0 then make new document with properties {URL:"https://chat.qwen.ai/"}
  repeat with wi from 1 to count of windows
    repeat with ti from 1 to count of tabs of window wi
      if URL of tab ti of window wi contains "chat.qwen.ai" then
        return (wi as text) & ":" & (ti as text)
      end if
    end repeat
  end repeat
  tell window 1 to make new tab with properties {URL:"https://chat.qwen.ai/"}
  return "1:" & ((count of tabs of window 1) as text)
end tell`;

const QWEN_PAGE_ENGINE = "(function () {\n  if (window.__qwbV === 1003) return;\n  window.__qwbV = 1003;\n  const w = window;\n  const realFetch = w.fetch.bind(w);\n  const SELM = '[class*=\"markdown\"],[class*=\"prose\"],[class*=\"message\"]';\n  let wq = [], wk = null;\n  function ensureWorker() {\n    if (wk) return;\n    const url = URL.createObjectURL(new Blob(['let h=null;onmessage=(e)=>{if(e.data===\"start\"){h=setInterval(()=>postMessage(0),250)}else{clearInterval(h)}}'], { type: 'text/javascript' }));\n    wk = new Worker(url);\n    wk.onmessage = () => { const q = wq; wq = []; q.forEach((r) => r()); };\n  }\n  const sleep = (ms) => {\n    ensureWorker(); wk.postMessage('start');\n    const n = Math.max(1, Math.round(ms / 250));\n    return new Promise((r) => { for (let i = 0; i < n; i++) { const q = wq; q.push(r); } });\n  };\n  function visible(el) { if (!el) return false; if (el.offsetParent !== null) return true; try { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; } catch (e) { return false; } }\n  const SELS = ['#chat-input', 'form textarea', 'textarea[placeholder]', 'main textarea', '[contenteditable=\"true\"][role=\"textbox\"]', 'textarea'];\n  function findComposer() {\n    for (const sel of SELS) {\n      let list; try { list = document.querySelectorAll(sel); } catch (e) { continue; }\n      for (const el of list) { if (el.disabled || el.readOnly) continue; if (sel !== SELS[0] && !visible(el)) continue; return el; }\n    }\n    return null;\n  }\n  function __qwbGrab() {\n    const mds = [].slice.call(document.querySelectorAll(SELM));\n    return mds.map((m) => (m.innerText || '').trim()).filter((t) => t.length > 5);\n  }\n  function __qwbMarkOld() {\n    [].slice.call(document.querySelectorAll(SELM)).forEach((el) => el.setAttribute('data-zq', '1'));\n  }\n  function __qwbNewNodes() {\n    return [].slice.call(document.querySelectorAll('[class*=\"markdown\"]:not([data-zq=\"1\"]),[class*=\"prose\"]:not([data-zq=\"1\"]),[class*=\"message\"]:not([data-zq=\"1\"])')).map((m) => (m.innerText || '').trim()).filter((t) => t.length > 3);\n  }\n  w.__qwbGrab = __qwbGrab;\n  (function resume() {\n    let pend = null;\n    try { pend = JSON.parse(sessionStorage.getItem('__qwbPending') || 'null'); } catch (e) {}\n    if (!pend || w.__qwbResult !== undefined) return;\n    w.__qwbPrompt = pend.prompt || '(bridge request)';\n    w.__qwbStage = 'resume-collect';\n    (async () => {\n      let stable = 0, lastSeen = '';\n      for (let i = 0; i < 500 && w.__qwbResult === undefined; i++) {\n        await sleep(600);\n        if (w.__qwbResult !== undefined) return;\n        const arr = __qwbGrab();\n        const cand = arr.filter((t) => !w.__qwbPrompt || t.slice(0, 120) !== String(w.__qwbPrompt).slice(0, 120)).pop();\n        if (!cand) continue;\n        if (cand === lastSeen) { stable++; if (stable >= 4) { const clean = cand.replace(/^\\s*Thinking (completed|done)\\s*\\n?/i, ''); w.__qwbResult = JSON.stringify({ answer: clean, thinking: '', error: null }); try { sessionStorage.removeItem('__qwbPending'); } catch (e) {} return; } }\n        else { stable = 0; lastSeen = cand; }\n      }\n    })();\n  })();\n  function setValue(ta, value) {\n    if (ta.isContentEditable) { ta.focus(); try { document.execCommand('selectAll', false, null); if (!document.execCommand('insertText', false, value)) throw 0; } catch (e) { ta.textContent = value; } ta.dispatchEvent(new InputEvent('input', { bubbles: true })); return; }\n    const proto = ta.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;\n    Object.getOwnPropertyDescriptor(proto, 'value').set.call(ta, value);\n    ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new Event('change', { bubbles: true }));\n  }\n  function dismissDialogs() {\n    document.querySelectorAll('[role=dialog]').forEach((d) => {\n      const x = [].slice.call(d.querySelectorAll('button')).filter((b) => !/sign in/i.test(b.innerText || ''))[0];\n      if (x) x.click();\n    });\n  }\n  w.__qwbSend = async function () {\n    try {\n      w.__qwbStage = 'idle-check';\n      let ta = null;\n      for (let i = 0; i < 240; i++) {\n        dismissDialogs();\n        ta = findComposer();\n        if (ta) break;\n        await sleep(500);\n      }\n      if (!ta) { w.__qwbResult = JSON.stringify({ error: { code: 'NO_COMPOSER', detail: 'chat.qwen.ai composer not found or busy' } }); return; }\n      w.__qwbStage = 'composing';\n      __qwbMarkOld();\n      setValue(ta, w.__qwbPrompt || '(bridge request)');\n      await sleep(300);\n      try { sessionStorage.setItem('__qwbPending', JSON.stringify({ prompt: w.__qwbPrompt || '(bridge request)' })); } catch (e) {}\n      w.__qwbStage = 'sending';\n      const b = document.querySelector('#send-message-button');\n      if (b && !b.disabled) b.click();\n      else ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));\n      w.__qwbStage = 'awaiting-stream';\n      // collector: hook result wins; else the first NEW (unmarked) message node to go stable\n      setTimeout(async () => {\n        let stable = 0, lastSeen = '';\n        for (let i = 0; i < 700 && w.__qwbResult === undefined; i++) {\n          await sleep(600);\n          if (w.__qwbResult !== undefined) return;\n          const cand = __qwbNewNodes().pop();\n          if (!cand) { stable = 0; continue; }\n          if (cand === lastSeen) { stable++; if (stable >= 4) { const clean = cand.replace(/^\\s*Thinking (completed|done)\\s*\\n?/i, ''); w.__qwbResult = JSON.stringify({ answer: clean, thinking: '', error: null }); return; } }\n          else { stable = 0; lastSeen = cand; }\n        }\n      }, 1200);\n      setTimeout(() => { if (w.__qwbResult === undefined) w.__qwbResult = JSON.stringify({ error: { code: 'ENGINE_TIMEOUT', detail: 'no answer within the in-page time budget' } }); }, 260000);\n    } catch (e) { w.__qwbResult = JSON.stringify({ error: { code: 'SEND', detail: String(e && e.message || e) } }); }\n  };\n  w.__qwbKick = async function () {\n    try {\n      const stored = localStorage.getItem('__qwbJobB64') || '';\n      localStorage.removeItem('__qwbJobB64');\n      const comp = stored[0] === 'c';\n      const bytes = Uint8Array.from(atob(stored.slice(1).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));\n      const txt = new TextDecoder().decode(bytes);\n      const j = JSON.parse(txt);\n      w.__qwbJob = { model: j.model, messages: j.messages };\n      w.__qwbPrompt = j.prompt || '(bridge request)';\n      await w.__qwbSend();\n    } catch (e) { const storedNow = (localStorage.getItem('__qwbJobB64') || '(gone)'); w.__qwbResult = JSON.stringify({ error: { code: 'KICK', detail: String(e && e.message || e) + ' | storedLen:' + storedNow.length + ' head:' + storedNow.slice(0, 10) + ' txtHead:' + (txt || '(none)').slice(0, 20) } }); }\n  };\n  w.__qwbKickAsync = w.__qwbKick;\n  if (!w.__qwbFetchHooked) {\n    w.__qwbFetchHooked = true;\n    w.__qwbNet = [];\n    w.fetch = async function (input, init) {\n      try {\n        const url = typeof input === 'string' ? input : (input && input.url) || '';\n        if (/\\/api\\//.test(url) && w.__qwbNet && w.__qwbNet.length < 40) w.__qwbNet.push((init && init.method || 'GET') + ' ' + url.slice(0, 90));\n        if (w.__qwbJob && /\\/api\\/chat\\/completions/.test(url) && init && typeof init.body === 'string') {\n          const job = w.__qwbJob; w.__qwbJob = null;\n          w.__qwbStage = 'hooked';\n          try { if (!w.__qwbOrigBody) w.__qwbOrigBody = String(init.body).slice(0, 4000); } catch (e) {}\n          try {\n            const pd = JSON.parse(init.body);\n            pd.model = job.model;\n            pd.messages = job.messages;\n            pd.stream = true;\n            init = Object.assign({}, init, { body: JSON.stringify(pd) });\n          } catch (e) {}\n          const res = await realFetch(input, init);\n          (async () => {\n            const acc = { answer: '', thinking: '', error: null };\n            try {\n              if (!res.ok || !res.body) { let t = ''; try { t = await res.clone().text(); } catch (e) {} acc.error = { code: 'HTTP_' + res.status, detail: ('chat.qwen.ai answered HTTP ' + res.status + ' ' + t).slice(0, 250) }; }\n              else {\n                const reader = res.body.tee()[1].getReader(); const dec = new TextDecoder(); let buf = '';\n                for (;;) {\n                  const r = await reader.read(); if (r.done) break;\n                  buf += dec.decode(r.value, { stream: true });\n                  const lines = buf.split('\\n'); buf = lines.pop();\n                  for (let l of lines) {\n                    l = l.replace(/\\r$/, '');\n                    if (l.indexOf('data: ') !== 0) continue;\n                    const raw = l.slice(6);\n                    if (raw.trim() === '[DONE]') break;\n                    let j; try { j = JSON.parse(raw); } catch (e) { continue; }\n                    const e2 = j.error || (j.choices && j.choices[0] && j.choices[0].error);\n                    if (e2) { acc.error = e2; break; }\n                    const d = (j.choices && j.choices[0] && j.choices[0].delta) || {};\n                    if (typeof d.content === 'string') acc.answer += d.content;\n                    if (d.reasoning_content) acc.thinking += d.reasoning_content;\n                  }\n                  if (acc.error) break;\n                }\n              }\n            } catch (e) { acc.error = { code: 'STREAM', detail: String(e && e.message || e) }; }\n            w.__qwbResult = JSON.stringify(acc);\n          })();\n          return res;\n        }\n      } catch (e) {}\n      return realFetch(input, init);\n    };\n  }\n})();";

async function injectQwenJS(js) {
  const b64 = Buffer.from(js, 'utf8').toString('base64');
  let resetErr = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const r0 = await qsa("window.__qwbSrc=''");
    if (r0.ok) { resetErr = ''; break; }
    resetErr = r0.err || 'reset failed'; await new Promise((r) => setTimeout(r, 1000));
  }
  if (resetErr) return { ok: false, why: resetErr };
  for (let i = 0; i < b64.length; i += 1800) {
    const r = await qsa(`window.__qwbSrc=(window.__qwbSrc||'')+'${b64.slice(i, i + 1800)}'`);
    if (!r.ok) return { ok: false, why: r.err || 'chunk write failed' };
  }
  const r = await qsa("(function(){try{const src=window.__qwbSrc||'';eval(atob(src));return 'KICKED len:'+src.length}catch(e){return 'ERR:'+e.message}})()");
  return r.ok && !String(r.out).startsWith('ERR') ? { ok: true } : { ok: false, why: r.err || r.out || 'engine eval failed' };
}

const QWEN_CTX_BUDGET = +(process.env.QWEN_CTX_BUDGET || 36000); // chars delivered to the page; head+tail kept
function windowMessages(messages, budget) {
  const chars = messages.map((m) => (m.content || '').length);
  const total = chars.reduce((a, b) => a + b, 0);
  if (total <= budget) return messages;
  const head = messages[0];
  const headLen = Math.min((head.content || '').length, 1500);
  const out = [{ ...head, content: head.content.slice(0, headLen) }];
  let used = headLen + 40;
  const tail = [];
  for (let i = messages.length - 1; i >= 1 && used < budget * 0.85; i--) {
    const len = (messages[i].content || '').length;
    if (used + len > budget * 0.85 && tail.length >= 2) break;
    tail.unshift(messages[i]); used += len;
  }
  out.push(...tail);
  out.push({ role: 'system', content: '[Earlier conversation truncated to fit the transport budget; answer from what is visible.]' });
  return out;
}
async function safariQwenChat(job) {
  const t0 = Date.now();
  const where = await osa(QWEN_ENSURE_TAB);
  if (!where.ok) return { error: { code: 'SAFARI_TAB', detail: where.err || 'could not open chat.qwen.ai in Safari' } };
  const wtp = String(where.out || '1:1').split(':');
  const TABREF = `tab ${parseInt(wtp[1], 10) || 1} of window ${parseInt(wtp[0], 10) || 1}`;
  QWEN_TABREF = TABREF;
  await osa('tell application "Safari" to set bounds of window ' + (parseInt(wtp[0], 10) || 1) + ' to {-32000, -32000, -31500, -31500}'); // off-screen: invisible but unthrottled
  const ready = await qsa("1+1");
  if (!ready.ok || parseFloat(ready.out) !== 2) return { error: { code: 'SAFARI_SETUP', detail: 'Safari AppleScript bridge not ready: ' + (ready.err || ready.out) + '. Enable Safari > Develop > Allow JavaScript from Apple Events.' } };
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if ((await osa(`tell application "Safari" to do JavaScript "document.readyState" in ${QWEN_TABREF}`)).out === 'complete') break;
  }
  const st = await qsa(`(localStorage.getItem('token')||'').length + ':' + (window.__qwbV||0) + ':' + (/Log in|Sign up/i.test((document.body.innerText||'').slice(0,800))?1:0)`);
  log('qwen-safari state', st.out || st.err, Date.now() - t0 + 'ms');
  let parts2 = String(st.out || '0:0:0').split(':');
  let tokLen = parseInt(parts2[0], 10) || 0;
  let loggedOut = parts2[2] === '1';
  // boot race: after a reload the app starts logged-out for a few seconds while the
  // refresh-token cookie restores the session; wait it out before declaring failure
  for (let i = 0; i < 10 && (tokLen === 0 || loggedOut); i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const re = await qsa(`(localStorage.getItem('token')||'').length + ':' + (window.__qwbV||0) + ':' + (/Log in|Sign up/i.test((document.body.innerText||'').slice(0,800))?1:0)`);
    const rr = String(re.out || '0:0:0').split(':');
    tokLen = parseInt(rr[0], 10) || 0; loggedOut = rr[2] === '1';
  }
  if (tokLen === 0 || loggedOut) {
    await qsa(`location.href='/auth'; 'nav'`);
    return { error: { code: 'QWEN_LOGIN', detail: 'chat.qwen.ai in Safari is not signed in. Sign in once in the Safari window that just came forward (Google / GitHub / Apple / email all work). The bridge handles everything after that, and Safari will stay signed in.' } };
  }
  const tok = userToken();
  if (tokLen === 0 && tok) {
    await qsa(`localStorage.setItem('token', ${JSON.stringify(tok)}); location.reload(); 'BOOTSTRAPPED'`);
    for (let i = 0; i < 25; i++) { await new Promise((r) => setTimeout(r, 1000)); if ((await osa(`tell application "Safari" to do JavaScript "document.readyState" in ${QWEN_TABREF}`)).out === 'complete') break; }
  }
  const ver = await qsa("(window.__qwbV||0)");
  if (parseInt(ver.out, 10) !== QWEN_ENGINE_V) {
    const inj = await injectQwenJS(QWEN_PAGE_ENGINE);
    log('qwen-safari inject', inj.ok ? 'ok' : inj.why, Date.now() - t0 + 'ms');
    if (!inj.ok) return { error: { code: 'SAFARI_JS', detail: inj.why } };
  }
  const winMessages = windowMessages(job.messages, QWEN_CTX_BUDGET);
  const payload = JSON.stringify({ model: job.model, messages: winMessages, prompt: String(job.promptText || '(bridge request)').slice(0, 600) });
  const comp = false; // compressed path reverted: WebKit inflate produced garbage for large payloads; raw chunks are proven
  const jobB64 = (comp ? deflateSync(Buffer.from(payload, 'utf8')) : Buffer.from(payload, 'utf8')).toString('base64url');
  const compressed = comp;
  const CH = 3000; // Safari's do JavaScript silently truncates large script args; 3KB chunks are safe
  for (let i = 0; i < jobB64.length; i += CH) {
    const piece = jobB64.slice(i, i + CH);
    const js = i === 0 ? `localStorage.setItem('__qwbJobB64','${comp ? 'c' : 'r'}${piece}'); 'S1'` : `localStorage.setItem('__qwbJobB64', localStorage.getItem('__qwbJobB64') + '${piece}'); 'SA'`;
    const r = await qsa(js);
    if (!r.ok) return { error: { code: 'SAFARI_SEND', detail: r.err || 'chunk write failed' } };
  }
  const setJob = await qsa(`window.__qwbResult=undefined; if(typeof window.__qwbKick==='function'){window.__qwbKick(); 'JOB-KICKED'}else{'NO-ENGINE'}`);
  log('qwen-safari setjob+kick', setJob.out || setJob.err, `${jobB64.length}B`, Date.now() - t0 + 'ms');
  if (setJob.out === 'NO-ENGINE') {
    const inj = await injectQwenJS(QWEN_PAGE_ENGINE);
    if (!inj.ok) return { error: { code: 'SAFARI_JS', detail: inj.why } };
    const re = await osa(`tell application "Safari" to do JavaScript "window.__qwbKick(); 'JOB-KICKED'" in ${QWEN_TABREF}`);
    if (!re.ok || re.out !== 'JOB-KICKED') return { error: { code: 'SAFARI_SEND', detail: re.err || re.out || 'could not hand the job to the page' } };
  } else if (!setJob.ok) return { error: { code: 'SAFARI_SEND', detail: setJob.err || setJob.out || 'could not hand the job to the page' } };
  qwenEngineGoodUntil = Date.now() + 300000;
  const deadline = Date.now() + (job.timeoutMs || 300000);
  const gaps = [300, 300, 500, 500, 750, 750, 1000, 1000, 1500, 2000];
  let s2 = '', n = -1;
  for (let i = 0; Date.now() < deadline; i++) {
    await new Promise((res) => setTimeout(res, gaps[Math.min(i, gaps.length - 1)]));
    let st2 = await osa(`tell application "Safari" to do JavaScript "(typeof window.__qwbResult==='string')?('R'+window.__qwbResult.length+'|'+window.__qwbResult.slice(0,30000)):('P '+(window.__qwbStage||'')+' v'+(window.__qwbV||0))" in ${QWEN_TABREF}`);
    if (st2.out.startsWith('R')) {
      const bar = st2.out.indexOf('|');
      n = parseInt(st2.out.slice(1, bar), 10) || 0;
      s2 = st2.out.slice(bar + 1);
      break;
    }
    if (st2.out.includes(' v0')) {
      // chat.qwen.ai hard-navigated on send and wiped the engine; sessionStorage pending job resumes on boot
      const inj = await injectQwenJS(QWEN_PAGE_ENGINE);
      log('poll re-inject', inj.ok ? 'ok' : inj.why);
      if (!inj.ok) return { error: { code: 'SAFARI_JS', detail: inj.why } };
      continue;
    }
    if (!st2.out.startsWith('P')) {
      // transient: Safari can hold an Apple Event for 30s+ while its JS engine is busy.
      // The answer may already be in the tab; one stalled osascript is not a verdict.
      if (st2.err && st2.err.includes('osascript timed out')) {
        log('poll osascript timed out; treating as transient and continuing to poll');
        if (Date.now() > deadline) return { error: { code: 'SAFARI_TIMEOUT', detail: 'osascript stalled at the deadline' } };
        continue;
      }
      return { error: { code: 'SAFARI_POLL', detail: st2.err || st2.out || 'lost the chat.qwen.ai tab' } };
    }
  }
  if (n < 0) return { error: { code: 'SAFARI_TIMEOUT', detail: 'no answer within the time budget' } };
  if (compressed && /DECOMPRESS/.test(s2)) {
    log('decompress failed in page; re-delivering raw');
    const rawB64 = Buffer.from(payload, 'utf8').toString('base64url');
    for (let i = 0; i < rawB64.length; i += CH) {
      const piece = rawB64.slice(i, i + CH);
      const js = i === 0 ? `localStorage.setItem('__qwbRaw','${piece}'); 'S1'` : `localStorage.setItem('__qwbRaw', localStorage.getItem('__qwbRaw') + '${piece}'); 'SA'`;
      const r = await qsa(js);
      if (!r.ok) return { error: { code: 'SAFARI_SEND', detail: r.err || 'raw chunk failed' } };
      f2 = false;
    }
    const k2 = await qsa(`window.__qwbResult=undefined; try{const raw=localStorage.getItem('__qwbRaw')||'';localStorage.setItem('__qwbJobB64','r'+raw.slice(1));localStorage.removeItem('__qwbRaw')}catch(e){}; window.__qwbKick(); 'JOB-KICKED'`);
    if (!k2.ok || k2.out !== 'JOB-KICKED') return { error: { code: 'SAFARI_SEND', detail: k2.err || k2.out || 'raw re-kick failed' } };
    const deadline2 = Date.now() + (job.timeoutMs || 200000);
    s2 = ''; n = -1;
    for (let i = 0; Date.now() < deadline2; i++) {
      await new Promise((res) => setTimeout(res, gaps[Math.min(i, gaps.length - 1)]));
      const st3 = await osa(`tell application "Safari" to do JavaScript "(typeof window.__qwbResult==='string')?('R'+window.__qwbResult.length+'|'+window.__qwbResult.slice(0,30000)):('P '+(window.__qwbStage||'')+' v'+(window.__qwbV||0))" in ${QWEN_TABREF}`);
      if (st3.out.startsWith('R')) { const bar = st3.out.indexOf('|'); n = parseInt(st3.out.slice(1, bar), 10) || 0; s2 = st3.out.slice(bar + 1); break; }
      if (st3.out.includes(' v0')) { const inj = await injectQwenJS(QWEN_PAGE_ENGINE); if (!inj.ok) return { error: { code: 'SAFARI_JS', detail: inj.why } }; continue; }
      if (!st3.out.startsWith('P')) {
        if (st3.err && st3.err.includes('osascript timed out')) {
          log('raw re-poll osascript timed out; continuing');
          if (Date.now() > deadline2) return { error: { code: 'SAFARI_TIMEOUT', detail: 'osascript stalled at the deadline' } };
          continue;
        }
        return { error: { code: 'SAFARI_POLL', detail: st3.err || st3.out || 'lost the tab' } };
      }
    }
    if (n < 0) return { error: { code: 'SAFARI_TIMEOUT', detail: 'no answer within the retry budget' } };
    for (let i = 30000; i < n; i += 30000) {
      const c = await qsa(`(window.__qwbResult||'').slice(${i},${i + 30000})`);
      if (!c.ok) return { error: { code: 'SAFARI_READ', detail: c.err } };
      s2 += c.out;
    }
  }
  for (let i = 30000; i < n; i += 30000) {
    const c = await qsa(`(window.__qwbResult||'').slice(${i},${i + 30000})`);
    if (!c.ok) return { error: { code: 'SAFARI_READ', detail: c.err || 'could not read the result' } };
    s2 += c.out;
  }
  try { return JSON.parse(s2); } catch { return { error: { code: 'SAFARI_PARSE', detail: 'result was not JSON: ' + s2.slice(0, 200) } };}
}

async function handleMessages(reqBody, res) {
  const requested = String(reqBody.model || 'qwen3-max');
  let tok = userToken();
  if (!tok && !MOCK) {
    const msg = `No Qwen token. Log in at chat.qwen.ai in Firefox once (the helper watches for it), or put localStorage.token into ${TOKEN_FILE}.`;
    log('AUTH missing');
    if (reqBody.stream) res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    else res.writeHead(200, { 'Content-Type': 'application/json' });
    const out = reqBody.stream;
    const emit = (txt) => {
      if (!out) return res.end(JSON.stringify({ id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [{ type: 'text', text: txt }], model: requested, stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: estTokens(txt) } }));
      sse(res, 'message_start', { type: 'message_start', message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [], model: requested, stop_reason: null, usage: { input_tokens: 0, output_tokens: 0 } } });
      sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: txt } });
      sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
      sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: estTokens(txt) } });
      sse(res, 'message_stop', { type: 'message_stop' });
      res.end();
    };
    return emit(msg);
  }
  let model = requested;
  if (!MOCK) {
    let list = MODEL_LIST && Date.now() - MODEL_LIST_AT < 600000 ? MODEL_LIST : await apiModels(tok);
    if (list && list.length) { MODEL_LIST = list; MODEL_LIST_AT = Date.now(); }
    else list = MODEL_LIST || FALLBACK_MODELS;
    if (!list.some((m) => m.id === requested)) {
      const alt = list.find((m) => /max/.test(m.id) && !/omni|vl/i.test(m.id)) || list[0];
      log(`model ${requested} not offered; routing to ${alt.id}`);
      model = alt.id;
    }
  }
  const messages = [{ role: 'system', content: typeof reqBody.system === 'string' ? reqBody.system : (reqBody.system || []).map((b) => b.text || '').join('\n') }, ...(reqBody.messages || [])].filter((m) => m.content);
  if (reqBody.stream) res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const ping = setInterval(() => { try { if (reqBody.stream) sse(res, 'ping', { type: 'ping' }); } catch {} }, 15000);
  const t0 = Date.now();
  let acc = MOCK ? { answer: 'QWEN-MOCK', thinking: '', error: null } : await qwenChat(tok, { model, messages });
  if (!MOCK && acc.error) {
    log('direct path blocked by gateway; falling back to the Safari page bridge');
    acc = await safariQwenChatLocked({ model, messages, promptText: (reqBody.messages || []).filter((m) => m.role === 'user').map((m) => textOf(m.content)).pop() || '(bridge request)', timeoutMs: +(process.env.QWEN_PROXY_TIMEOUT || 280000) });
    if (acc.error && ['NO_COMPOSER', 'ENGINE_TIMEOUT', 'SAFARI_TIMEOUT'].includes(acc.error.code)) {
      log('stuck page detected; reloading chat.qwen.ai tab and retrying once');
      await qsa("location.reload(); 1");
      for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 1000)); if ((await osa(`tell application "Safari" to do JavaScript "document.readyState" in ${QWEN_TABREF}`)).out === 'complete') break; }
      acc = await safariQwenChatLocked({ model, messages, promptText: (reqBody.messages || []).filter((m) => m.role === 'user').map((m) => textOf(m.content)).pop() || '(bridge request)', timeoutMs: +(process.env.QWEN_PROXY_TIMEOUT || 280000) });
    }
  }
  clearInterval(ping);
  if (acc.error && acc.error.code === 'HTTP_401') {
    log('token rejected');
    acc = { answer: 'Your chat.qwen.ai session token expired. Log in again at chat.qwen.ai in Firefox (the helper re-extracts it), or refresh ' + TOKEN_FILE + '.', thinking: '', error: null };
  }
  if (acc.error) {
    log('ERROR', JSON.stringify(acc.error).slice(0, 140));
    const msg = `chat.qwen.ai refused the completion (${requested}): ${acc.error.detail || JSON.stringify(acc.error)}`;
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json' });
    if (!reqBody.stream) return res.end(JSON.stringify({ id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [{ type: 'text', text: msg }], model: requested, stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: estTokens(msg) } }));
    sse(res, 'message_start', { type: 'message_start', message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [], model: requested, usage: { input_tokens: 0, output_tokens: 0 } } });
    sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: msg } });
    sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
    sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: estTokens(msg) } });
    sse(res, 'message_stop', { type: 'message_stop' });
    return res.end();
  }
  const text = (acc.answer || '(empty answer)');
  log(`OK ${requested} ${text.length}B ${(Date.now() - t0)}ms`);
  if (reqBody.stream) {
    sse(res, 'message_start', { type: 'message_start', message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [], model: requested, usage: { input_tokens: estTokens(textOf(messages)), output_tokens: 0 } } });
    let idx = 0;
    if (acc.thinking) {
      sse(res, 'content_block_start', { type: 'content_block_start', index: idx, content_block: { type: 'thinking', thinking: '' } });
      sse(res, 'content_block_delta', { type: 'content_block_delta', index: idx, delta: { type: 'thinking_delta', thinking: acc.thinking } });
      sse(res, 'content_block_stop', { type: 'content_block_stop', index: idx }); idx++;
    }
    sse(res, 'content_block_start', { type: 'content_block_start', index: idx, content_block: { type: 'text', text: '' } });
    sse(res, 'content_block_delta', { type: 'content_block_delta', index: idx, delta: { type: 'text_delta', text } });
    sse(res, 'content_block_stop', { type: 'content_block_stop', index: idx });
    sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: estTokens(text) } });
    sse(res, 'message_stop', { type: 'message_stop' });
    res.end();
  } else {
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json' });
    const blocks = [];
    if (acc.thinking) blocks.push({ type: 'thinking', thinking: acc.thinking });
    blocks.push({ type: 'text', text });
    res.end(JSON.stringify({ id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: blocks, model: requested, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: estTokens(textOf(messages)), output_tokens: estTokens(text) } }));
  }
}

createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];
  try {
    if (req.method === 'GET' && (url === '/healthz' || url === '/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: true, authed: !!userToken() })); }
    if (req.method === 'GET' && url === '/v1/models') {
      let list = null;
      if (userToken()) { list = MODEL_LIST && Date.now() - MODEL_LIST_AT < 600000 ? MODEL_LIST : await apiModels(userToken()); if (list) { MODEL_LIST = list; MODEL_LIST_AT = Date.now(); } }
      const models = list && list.length ? list : (MODEL_LIST || FALLBACK_MODELS);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: models.map((m) => ({ id: m.id, display_name: m.name })) }));
    }
    if (req.method === 'POST' && url === '/token') {
      let body = '';
      for await (const ch of req) body += ch;
      const m = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/.exec(body);
      if (!m) { res.writeHead(400).end('{"error":"no jwt found in body"}'); return; }
      mkdirSync(join(TOKEN_FILE, '..'), { recursive: true });
      writeFileSync(TOKEN_FILE, m[0], { mode: 0o600 });
      log('token received via /token endpoint');
      res.writeHead(200).end('{"ok":true}');
      return;
    }
    if (req.method === 'POST' && (url === '/v1/messages' || url === '/messages')) {
      let body = '';
      for await (const ch of req) body += ch;
      let parsed; try { parsed = JSON.parse(body || '{}'); } catch { res.writeHead(400).end('{"error":"bad json"}'); return; }
      return await handleMessages(parsed, res);
    }
    res.writeHead(404).end('{"error":"not found"}');
  } catch (e) { log('CRASH', e.stack || e); try { res.writeHead(500).end('{"error":"crash"}'); } catch {} }
}).listen(PORT, '127.0.0.1', () => log(`qwen provider on http://127.0.0.1:${PORT} (authed: ${!!userToken()})`));
