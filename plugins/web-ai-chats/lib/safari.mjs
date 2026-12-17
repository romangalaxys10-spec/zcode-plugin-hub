// Real-Safari page driver. We drive the user's own Safari (the browser that
// already holds their Qwen / Yandex sessions) through AppleScript, type like a
// person, and read the answer off the page. No headless Chrome, no Playwright
// fingerprint, no "HeadlessChrome" UA. First-run login happens in the visible
// window; after that the tab is parked off-screen so it does not steal focus.
//
// macOS only. Enable once: Safari > Settings > Advanced > Show Develop menu,
// then Develop > Allow JavaScript from Apple Events.

import { spawn } from 'node:child_process';

// One Safari conversation at a time. Two adapters typing into the same
// browser interleave Apple Events and lose answers.
let safariLock = Promise.resolve();
export function withSafari(fn) {
  const run = safariLock.then(fn, fn);
  safariLock = run.then(() => {}, () => {});
  return run;
}

export function osa(script, timeoutMs = 30000) {
  return new Promise((resolve) => {
    let out = '', err = '';
    let p;
    try {
      p = spawn('/usr/bin/osascript', ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      return resolve({ ok: false, out: '', err: String(e) });
    }
    const t = setTimeout(() => {
      try { p.kill('SIGKILL'); } catch {}
      resolve({ ok: false, out: out.trim(), err: 'osascript timed out' });
    }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => { clearTimeout(t); resolve({ ok: code === 0, out: out.trim(), err: err.trim() }); });
    p.on('error', (e) => { clearTimeout(t); resolve({ ok: false, out: out.trim(), err: String(e) }); });
  });
}

/** Find a tab whose URL contains `host` (or open one) and run JS in it, atomically. */
export function qsa(host, js, timeoutMs = 30000) {
  const esc = String(js).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const script = [
    'tell application "Safari"',
    '  if (count of windows) = 0 then make new document with properties {URL:"https://' + host + '/"}',
    '  repeat with wi from 1 to count of windows',
    '    repeat with ti from 1 to count of tabs of window wi',
    '      if URL of tab ti of window wi contains "' + host + '" then',
    '        return do JavaScript "' + esc + '" in tab ti of window wi',
    '      end if',
    '    end repeat',
    '  end repeat',
    '  tell window 1 to make new tab with properties {URL:"https://' + host + '/"}',
    '  delay 1',
    '  repeat with wi from 1 to count of windows',
    '    repeat with ti from 1 to count of tabs of window wi',
    '      if URL of tab ti of window wi contains "' + host + '" then',
    '        return do JavaScript "' + esc + '" in tab ti of window wi',
    '      end if',
    '    end repeat',
    '  end repeat',
    '  error "no ' + host + ' tab"',
    'end tell',
  ].join('\n');
  return osa(script, timeoutMs);
}

export async function ensureTab(host, { visible = false } = {}) {
  const where = await osa([
    'tell application "Safari"',
    '  if (count of windows) = 0 then make new document with properties {URL:"https://' + host + '/"}',
    '  repeat with wi from 1 to count of windows',
    '    repeat with ti from 1 to count of tabs of window wi',
    '      if URL of tab ti of window wi contains "' + host + '" then',
    '        return (wi as text) & ":" & (ti as text)',
    '      end if',
    '    end repeat',
    '  end repeat',
    '  tell window 1 to make new tab with properties {URL:"https://' + host + '/"}',
    '  return "1:" & ((count of tabs of window 1) as text)',
    'end tell',
  ].join('\n'));
  if (!where.ok) return where;
  const [w, t] = String(where.out || '1:1').split(':');
  const tabref = `tab ${parseInt(t, 10) || 1} of window ${parseInt(w, 10) || 1}`;
  if (visible) {
    await osa('tell application "Safari" to activate');
    await osa('tell application "Safari" to set bounds of window ' + (parseInt(w, 10) || 1) + ' to {80, 80, 1100, 800}');
  } else {
    // Off-screen: invisible to the user, still a real unthrottled WebKit view.
    await osa('tell application "Safari" to set bounds of window ' + (parseInt(w, 10) || 1) + ' to {-32000, -32000, -31500, -31500}');
  }
  return { ok: true, out: where.out, tabref, win: parseInt(w, 10) || 1 };
}

export async function waitReady(host, tabref, tries = 20) {
  for (let i = 0; i < tries; i++) {
    await new Promise((r) => setTimeout(r, 800));
    const st = await osa(`tell application "Safari" to do JavaScript "document.readyState" in ${tabref}`);
    if (st.out === 'complete') return true;
  }
  return false;
}

/**
 * Type `text` into the page's composer the way a person does: focus, then
 * insert in small chunks with human-ish pauses. Runs entirely inside the page
 * so we do not pay an Apple Event per character.
 */
export const HUMAN_TYPE_ENGINE = `
(function () {
  if (window.__wacTypeV === 11) return;
  window.__wacTypeV = 11;
  // Off-screen Safari throttles setTimeout. A Worker clock keeps the pause
  // honest; without it the human-typer never finishes in a hidden tab.
  let __wacWk = null;
  window.__wacSleep = (ms) => new Promise((r) => {
    if (!document.hidden) return setTimeout(r, ms);
    try {
      if (!__wacWk) {
        const url = URL.createObjectURL(new Blob(['onmessage=(e)=>{setTimeout(()=>postMessage(0), e.data)}'], { type: 'text/javascript' }));
        __wacWk = new Worker(url);
        __wacWk.onmessage = () => r();
      }
      __wacWk.postMessage(ms);
    } catch (e) { setTimeout(r, ms); }
  });
  window.__wacVisible = (el) => {
    if (!el) return false;
    if (el.offsetParent !== null) return true;
    try { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; } catch (e) { return false; }
  };
  window.__wacComposer = function () {
    const sels = [
      'textarea[placeholder]',
      '#chat-input',
      'form textarea',
      'main textarea',
      '[contenteditable="true"][role="textbox"]',
      '[contenteditable="true"]',
      'textarea',
    ];
    for (const sel of sels) {
      let list; try { list = document.querySelectorAll(sel); } catch (e) { continue; }
      for (const el of list) {
        if (el.disabled || el.readOnly) continue;
        if (sel !== sels[0] && !window.__wacVisible(el)) continue;
        return el;
      }
    }
    return null;
  };
  window.__wacSetValue = function (ta, value) {
    if (ta.isContentEditable) {
      ta.focus();
      try {
        document.execCommand('selectAll', false, null);
        if (!document.execCommand('insertText', false, value)) throw 0;
      } catch (e) { ta.textContent = value; }
      ta.dispatchEvent(new InputEvent('input', { bubbles: true }));
      return;
    }
    const proto = ta.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(ta, value);
    // React's value tracker: without this reset the app still thinks the
    // composer is empty, so Send is a no-op even though the DOM has text.
    if (ta._valueTracker) {
      try { ta._valueTracker.setValue(''); } catch (e) {}
    }
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.dispatchEvent(new Event('change', { bubbles: true }));
  };
  // Chunked insert with jitter. 1-3 chars per tick, 25-90ms — well inside
  // human typing cadence for a long prompt, and one page-side loop.
  window.__wacTypeResult = null;
  window.__wacHumanTypeB64 = function () {
    let text = '';
    try {
      const b64 = sessionStorage.getItem('__wacQ') || '';
      sessionStorage.removeItem('__wacQ');
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      text = new TextDecoder().decode(bytes);
    } catch (e) {
      window.__wacTypeResult = 'DECODE:' + e.message;
      return window.__wacTypeResult;
    }
    return window.__wacHumanType(text);
  };
  // Synchronous on purpose. Hidden Safari pauses timers and often blob
  // Workers, so any awaited sleep in here never resolves and the typer
  // looks like a hang. Human pacing lives Node-side, between kick and send.
  window.__wacHumanType = function (text) {
    try {
      window.__wacDismiss && window.__wacDismiss();
      const ta = window.__wacComposer();
      if (!ta) { window.__wacTypeResult = 'NO_COMPOSER'; return window.__wacTypeResult; }
      ta.focus();
      ta.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
      if (ta.isContentEditable) {
        try { document.execCommand('selectAll', false, null); document.execCommand('delete', false, null); } catch (e) {}
        if (!document.execCommand('insertText', false, text)) ta.textContent += text;
        ta.dispatchEvent(new InputEvent('input', { bubbles: true }));
      } else {
        window.__wacSetValue(ta, text);
      }
      window.__wacTypeResult = 'TYPED ' + text.length;
      return window.__wacTypeResult;
    } catch (e) {
      window.__wacTypeResult = 'TYPE_ERR:' + (e && e.message || e);
      return window.__wacTypeResult;
    }
  };
  window.__wacClickSend = function () {
    const ta = window.__wacComposer();
    if (!ta) return 'NO_COMPOSER';
    const byId = document.querySelector('#send-message-button');
    const byClass = document.querySelector('button.send-button, .send-button');
    const btns = [].slice.call(document.querySelectorAll('button, [role="button"]'));
    const labelled = btns.filter((b) => {
      const t = (b.getAttribute('aria-label') || b.innerText || '').toLowerCase();
      return /send|отправить|submit/.test(t) && !b.disabled;
    })[0];
    const b = (byId && !byId.disabled ? byId : null) || (byClass && !byClass.disabled ? byClass : null) || labelled;
    if (b) { b.click(); return 'CLICKED'; }
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    return 'ENTER';
  };
  // In-page call to the site's own chat API. Same Safari TLS fingerprint and
  // cookies the logged-in user has. This is how the page itself talks, so the
  // alibaba-ga 504 that kills Node-side fetch does not apply here.
  window.__wacApiAsk = async function (payload) {
    window.__wacApiResult = undefined;
    try {
      const res = await fetch('/api/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      if (!res.ok || !res.body) {
        let t = '';
        try { t = await res.text(); } catch (e) {}
        window.__wacApiResult = JSON.stringify({ error: { code: 'HTTP_' + res.status, detail: ('HTTP ' + res.status + ' ' + t).slice(0, 300) } });
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      const acc = { answer: '', thinking: '', error: null };
      outer: for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\\n');
        buf = lines.pop();
        for (let l of lines) {
          l = l.replace(/\\r$/, '');
          if (l.indexOf('data: ') !== 0) continue;
          const raw = l.slice(6);
          if (raw.trim() === '[DONE]') break outer;
          let j;
          try { j = JSON.parse(raw); } catch (e) { continue; }
          const err = j.error || (j.choices && j.choices[0] && j.choices[0].error);
          if (err) { acc.error = err; break outer; }
          const d = (j.choices && j.choices[0] && j.choices[0].delta) || {};
          if (typeof d.content === 'string') acc.answer += d.content;
          else if (d.content && typeof d.content === 'object') {
            const parts = [].concat(d.content);
            for (const p of parts) {
              if (p.type === 'text') acc.answer += p.text || '';
              if (p.type === 'thinking' || p.type === 'reasoning') acc.thinking += p.thinking || p.text || '';
            }
          }
          if (d.reasoning_content) acc.thinking += d.reasoning_content;
        }
      }
      window.__wacApiResult = JSON.stringify(acc);
    } catch (e) {
      window.__wacApiResult = JSON.stringify({ error: { code: 'PAGE_FETCH', detail: String(e && e.message || e) } });
    }
  };
  window.__wacMarkOld = function () {
    const sel = '[class*="markdown"],[class*="prose"],[class*="message"],[class*="answer"],[class*="response"],.qwen-chat-message,[data-testid]';
    [].slice.call(document.querySelectorAll(sel)).forEach((el) => el.setAttribute('data-wac-old', '1'));
  };
  const FEEDBACK_RE = /which response do you prefer|select one to continue|AI-generated content may not be accurate|Response [12]/i;
  // Last assistant bubble, not "first unmarked": Qwen reuses nodes, so a
  // mark-and-diff collector returns the previous turn's text.
  window.__wacNewText = function () {
    const pick = (sel) => {
      const n = [].slice.call(document.querySelectorAll(sel));
      if (!n.length) return '';
      let t = (n[n.length - 1].innerText || '').trim();
      t = t.replace(/^\\s*Thinking (completed|done)\\s*/i, '');
      t = t.replace(/\\s*\\d+\\/\\d+\\s*$/, '');
      if (FEEDBACK_RE.test(t)) return '';
      return t;
    };
    return pick('.qwen-chat-message-assistant')
      || pick('[class*="markdown"],[class*="prose"]')
      || '';
  };
  window.__wacAsstCount = function () {
    const q = document.querySelectorAll('.qwen-chat-message-assistant').length;
    if (q) return q;
    return document.querySelectorAll('[class*="markdown"]').length;
  };
  window.__wacDismiss = function () {
    document.querySelectorAll('[role="dialog"], [class*="captcha"], [id*="captcha"]').forEach((d) => {
      const txt = (d.innerText || '');
      if (/captcha|robot|подтвердите|смартфон/i.test(txt)) {
        // Do not auto-solve. Surface it.
        window.__wacCaptcha = txt.slice(0, 200);
        return;
      }
      const x = [].slice.call(d.querySelectorAll('button')).filter((b) => !/sign in|войти/i.test(b.innerText || ''))[0];
      if (x) x.click();
    });
  };
})();
`;

export async function injectEngine(host) {
  // Safari do-JS truncates large args; ship the engine in base64 chunks.
  const b64 = Buffer.from(HUMAN_TYPE_ENGINE, 'utf8').toString('base64');
  await qsa(host, "window.__wacSrc=''");
  for (let i = 0; i < b64.length; i += 1800) {
    const r = await qsa(host, `window.__wacSrc=(window.__wacSrc||'')+'${b64.slice(i, i + 1800)}'`);
    if (!r.ok) return { ok: false, why: r.err || 'chunk write failed' };
  }
  const r = await qsa(host, "(function(){try{eval(atob(window.__wacSrc||''));return 'OK v'+(window.__wacTypeV||0)}catch(e){return 'ERR:'+e.message}})()");
  const ok = r.ok && String(r.out).startsWith('OK') && String(r.out).includes('11');
  return ok ? { ok: true } : { ok: false, why: r.out || r.err || 'engine did not report v11' };
}

export async function ensureEngine(host) {
  const v = await qsa(host, '(window.__wacTypeV||0)');
  if (parseInt(v.out, 10) === 11) return { ok: true };
  return injectEngine(host);
}

/**
 * Call the site's own /api/chat/completions from inside the Safari tab.
 * Returns the parsed {answer, thinking, error} object (or {error}).
 */
export async function safariApiChat(host, payload, timeoutMs = 180000) {
  return withSafari(() => safariApiChatInner(host, payload, timeoutMs));
}

async function safariApiChatInner(host, payload, timeoutMs = 180000) {
  const tab = await ensureTab(host, { visible: false });
  if (!tab.ok) return { error: { code: 'SAFARI_TAB', detail: tab.err || 'no tab' } };
  await waitReady(host, tab.tabref, 10);
  const eng = await ensureEngine(host);
  if (!eng.ok) return { error: { code: 'SAFARI_JS', detail: eng.why } };
  // Ship the payload in chunks (same truncation limit as the question).
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  await qsa(host, "sessionStorage.setItem('__wacApi','')");
  for (let i = 0; i < b64.length; i += 1800) {
    const piece = b64.slice(i, i + 1800);
    const js = i === 0
      ? `sessionStorage.setItem('__wacApi','${piece}'); 'P1'`
      : `sessionStorage.setItem('__wacApi', sessionStorage.getItem('__wacApi') + '${piece}'); 'PA'`;
    const r = await qsa(host, js);
    if (!r.ok) return { error: { code: 'SAFARI_SEND', detail: r.err || 'payload chunk failed' } };
  }
  const kick = await qsa(host, `
    (function () {
      try {
        const b64 = sessionStorage.getItem('__wacApi') || '';
        sessionStorage.removeItem('__wacApi');
        const bytes = Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); });
        const payload = JSON.parse(new TextDecoder().decode(bytes));
        window.__wacApiAsk(payload);
        return 'API_KICKED';
      } catch (e) { return 'API_ERR:' + e.message; }
    })()
  `, 15000);
  if (!kick.ok || !String(kick.out).includes('API_KICKED')) {
    return { error: { code: 'SAFARI_API_KICK', detail: kick.out || kick.err || 'could not start the in-page call' } };
  }
  const deadline = Date.now() + timeoutMs;
  for (let i = 0; Date.now() < deadline; i++) {
    await new Promise((r) => setTimeout(r, i < 3 ? 400 : 900));
    const st = await qsa(host, `(typeof window.__wacApiResult==='string') ? window.__wacApiResult : 'PENDING'`, 20000);
    if (!st.ok) {
      if (st.err && st.err.includes('osascript timed out')) continue;
      return { error: { code: 'SAFARI_POLL', detail: st.err || 'lost the tab' } };
    }
    if (st.out === 'PENDING') continue;
    try {
      return JSON.parse(st.out);
    } catch {
      return { error: { code: 'SAFARI_PARSE', detail: 'api result was not JSON: ' + st.out.slice(0, 200) } };
    }
  }
  return { error: { code: 'SAFARI_TIMEOUT', detail: 'in-page chat call did not finish in time' } };
}

/**
 * Human-typed send + stable-answer collect.
 * Returns { answer, thinking?, captcha?, raw? }
 */
export async function humanAsk(host, question, opts = {}) {
  // Serialize every real-browser conversation.
  return withSafari(() => humanAskInner(host, question, opts));
}

async function humanAskInner(host, question, {
  timeoutMs = 180000,
  newChat = true,
  visible = false,
  clickFeature = null, // e.g. 'Agent Mode' — best-effort toolbar click before typing
} = {}) {
  const tab = await ensureTab(host, { visible });
  if (!tab.ok) return { error: { code: 'SAFARI_TAB', detail: tab.err || 'could not open ' + host } };
  const tabref = tab.tabref;
  const ready = await qsa(host, '1+1');
  if (!ready.ok || parseFloat(ready.out) !== 2) {
    return {
      error: {
        code: 'SAFARI_SETUP',
        detail: 'Safari AppleScript bridge not ready. Enable Safari > Develop > Allow JavaScript from Apple Events, then retry. (' + (ready.err || ready.out) + ')',
      },
    };
  }
  await waitReady(host, tabref, 15);
  const eng = await ensureEngine(host);
  if (!eng.ok) return { error: { code: 'SAFARI_JS', detail: eng.why } };

  if (newChat) {
    // The sidebar New Chat button does not always navigate. Hard-nav home.
    await qsa(host, `if (location.pathname !== '/') { location.href = '/'; 'NAV' } else { 'ALREADY_HOME' }`);
    await new Promise((r) => setTimeout(r, 2000));
    await waitReady(host, tabref, 10);
    await ensureEngine(host);
  }

  if (clickFeature) {
    await qsa(host, `
      const want = ${JSON.stringify(clickFeature)}.toLowerCase();
      const b = [].slice.call(document.querySelectorAll('button,[role="button"],[aria-label]'))
        .find((el) => ((el.innerText || el.getAttribute('aria-label') || '')).toLowerCase().includes(want));
      if (b) { b.click(); 'FEATURE' } else { 'NO_FEATURE' }
    `);
    await new Promise((r) => setTimeout(r, 700));
  }

  await qsa(host, 'window.__wacCaptcha=undefined; window.__wacMarkOld(); window.__wacDismiss(); "MARKED"');
  // Ship the question in base64 chunks. Safari's do-JS truncates long script
  // args; a 20k-char code review would otherwise arrive as a stub.
  const qB64 = Buffer.from(question, 'utf8').toString('base64');
  await qsa(host, "sessionStorage.setItem('__wacQ','')");
  for (let i = 0; i < qB64.length; i += 1800) {
    const piece = qB64.slice(i, i + 1800);
    const js = i === 0
      ? `sessionStorage.setItem('__wacQ','${piece}'); 'Q1'`
      : `sessionStorage.setItem('__wacQ', sessionStorage.getItem('__wacQ') + '${piece}'); 'QA'`;
    const r = await qsa(host, js);
    if (!r.ok) return { error: { code: 'SAFARI_SEND', detail: r.err || 'question chunk failed' } };
  }
  // Safari do-JS is sync here. Kick, read the flag, retry if the SPA has
  // not mounted the composer yet. Pacing (the human part) is Node-side.
  let typed = { ok: false, out: '', err: '' };
  for (let attempt = 0; attempt < 8; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 200 : 900 + Math.random() * 400));
    await qsa(host, "window.__wacTypeResult=undefined; window.__wacHumanTypeB64(); 'KICKED'", 15000);
    typed = await qsa(host, "String(window.__wacTypeResult===undefined ? 'PENDING' : window.__wacTypeResult)", 15000);
    if (typed.ok && /TYPED|TYPE_ERR|DECODE/.test(String(typed.out))) break;
  }
  if (!typed.ok || !String(typed.out).includes('TYPED')) {
    return { error: { code: 'NO_COMPOSER', detail: typed.out || typed.err || 'composer not found on ' + host } };
  }
  // Human pause between "finished typing" and "hit send".
  await new Promise((r) => setTimeout(r, 400 + Math.random() * 500));
  const before = await qsa(host, `JSON.stringify({ t: window.__wacNewText() || '', n: window.__wacAsstCount() })`);
  let beforeTxt = '', beforeN = 0;
  try { const j = JSON.parse(before.out || '{}'); beforeTxt = j.t || ''; beforeN = j.n || 0; } catch {}
  await qsa(host, 'window.__wacClickSend()');

  // Wait for a last-assistant text that is different from the previous turn
  // and then goes stable. Without the "different from before" guard we return
  // the old answer the moment it looks stable.
  const deadline = Date.now() + timeoutMs;
  let last = '', stable = 0;
  for (let i = 0; Date.now() < deadline; i++) {
    await new Promise((r) => setTimeout(r, i < 4 ? 800 : 1100 + Math.random() * 400));
    const st = await qsa(host, `
      (window.__wacCaptcha ? 'CAPTCHA|' + window.__wacCaptcha :
        'TXT|' + JSON.stringify({ t: window.__wacNewText() || '', n: window.__wacAsstCount() }))
    `, 20000);
    if (!st.ok) {
      if (st.err && st.err.includes('osascript timed out')) continue;
      return { error: { code: 'SAFARI_POLL', detail: st.err || st.out || 'lost the ' + host + ' tab' } };
    }
    if (st.out.startsWith('CAPTCHA|')) {
      return {
        error: {
          code: 'CAPTCHA',
          detail: host + ' is showing a captcha in the Safari tab. Solve it once in the window (we never auto-solve), then ask again.',
          captcha: st.out.slice(8),
        },
      };
    }
    const raw = st.out.replace(/^TXT\|/, '');
    let txt = '', n = 0;
    try { const j = JSON.parse(raw); txt = j.t || ''; n = j.n || 0; } catch { txt = raw; }
    // A new assistant node means this turn answered; accept it even if the
    // text equals the previous turn (same question asked twice).
    const isNewTurn = n > beforeN;
    if (txt && (isNewTurn || txt !== beforeTxt) && txt === last) {
      stable++;
      if (stable >= 3) return { answer: txt };
    } else {
      stable = 0;
      last = txt;
    }
  }
  return last && (last !== beforeTxt || last)
    ? { answer: last, partial: true }
    : { error: { code: 'TIMEOUT', detail: 'no new answer on ' + host + ' within the time budget' } };
}

export { qsa as safariJs, osa as appleScript };
