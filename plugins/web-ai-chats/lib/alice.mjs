// Yandex Alice (alice.yandex.ru) adapter.
//
// Primary path: the user's real Safari tab on alice.yandex.ru. We type the
// question like a person, wait for the answer to go stable, and read it off
// the page. That is the transport Yandex cannot tell apart from the human
// who is already logged in (or using the anonymous web chat).
//
// Community reverse projects (smka/YandexGPT, arielwk/Unofficial-YandexGPT-API,
// habr 803243) describe a cookie-based HTTP path using `Yandex_CGI`. That
// endpoint is not verified from this machine, so it is a fallback probe only,
// never the default. Attribution: based on those public write-ups, not
// independently confirmed.
//
// Modes:
//   basic — "Базовый режим" / YandexGPT 5 Lite (anonymous-friendly)
//   pro   — "Продвинутый режим" / YandexGPT 5 Pro (usually needs a Yandex login)

import { sanitizeQuestion, limits, log, sleep, FIREFOX_UA } from './humanize.mjs';
import { applyApex } from './apex.mjs';
import { humanAsk, ensureTab, qsa, waitReady, ensureEngine } from './safari.mjs';

const HOST = 'alice.yandex.ru';

export async function askAlice(question, {
  pro = false,
  timeoutMs = 180000,
  newChat = true,
  visible = false,
  apex = 'auto',
} = {}) {
  const q = applyApex(sanitizeQuestion(question), apex);
  if (!q) return { error: { code: 'EMPTY_QUESTION', detail: 'question is required' } };
  await limits.alice.take();

  const tab = await ensureTab(HOST, { visible });
  if (!tab.ok) {
    return { error: { code: 'SAFARI_TAB', detail: tab.err || 'could not open alice.yandex.ru in Safari' } };
  }
  await waitReady(HOST, tab.tabref, 15);
  await ensureEngine(HOST);

  // Logged-in? Anonymous web chat still works for the basic mode.
  const auth = await qsa(HOST, `
    (function () {
      const t = (document.body.innerText || '').slice(0, 1500);
      const logged = /выйти|logout|мой круг|профиль/i.test(t) || !/войти|log in/i.test(t);
      const anon = /войти|log in|авторизуй/i.test(t);
      return (anon ? 'ANON' : 'LOGGED') + ':' + (document.cookie.includes('Yandex_CGI') ? 'CGI' : 'NO_CGI');
    })()
  `);
  log('alice state', auth.out || auth.err);

  if (pro) {
    // Switch to Продвинутый / Pro if the pill exists.
    await qsa(HOST, `
      const b = [].slice.call(document.querySelectorAll('button,[role="button"],[class*="mode"],span'))
        .find((el) => /продвинут|pro|advanced/i.test(el.innerText || el.getAttribute('aria-label') || ''));
      if (b) { b.click(); 'PRO' } else { 'NO_PRO_PILL' }
    `);
    await sleep(900);
  }

  let r = await humanAsk(HOST, q, { timeoutMs, newChat, visible: false });
  // Arena / "which response do you prefer" means the turn landed in a compare
  // view. Force a fresh chat and ask again once.
  const arena = /which response do you prefer|select one to continue|Response [12]/i;
  if ((!r.error && (!r.answer || arena.test(r.answer || ''))) || r.error?.code === 'TIMEOUT') {
    log('alice: arena or empty; retrying in a new chat');
    r = await humanAsk(HOST, q, { timeoutMs, newChat: true, visible: false });
  }
  if (r.error && r.error.code === 'CAPTCHA') {
    await ensureTab(HOST, { visible: true });
    return r;
  }
  if (r.error && /войти|auth|login/i.test(r.error.detail || '')) {
    await ensureTab(HOST, { visible: true });
    return {
      ...r,
      error: {
        ...r.error,
        detail: (r.error.detail || '') + ' Log in to Yandex once in the Safari window, then retry.',
      },
    };
  }
  if (!r.error && r.answer) return { ...r, via: 'safari', mode: pro ? 'pro' : 'basic' };
  return r;
}

/**
 * Best-effort HTTP probe with a Yandex_CGI cookie, if the user exported one.
 * Not the default path. Returns null when we have no cookie / the endpoint
 * does not answer — callers then stay on Safari.
 */
export async function askAliceHttp(question, { timeoutMs = 30000 } = {}) {
  const cookie = process.env.YANDEX_CGI || process.env.ALICE_YANDEX_CGI;
  if (!cookie) return null;
  const q = sanitizeQuestion(question);
  await limits.alice.take();
  // Unverified endpoint from community write-ups. Treat any non-2xx or
  // non-stream body as "this path is dead" and let Safari take over.
  const candidates = [
    'https://alice.yandex.ru/api/v1/chat',
    'https://yandex.ru/alice/completions',
  ];
  for (const url of candidates) {
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': FIREFOX_UA,
          Origin: 'https://alice.yandex.ru',
          Referer: 'https://alice.yandex.ru/',
          Cookie: `Yandex_CGI=${cookie}`,
        },
        body: JSON.stringify({ text: q, stream: true }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) { log('alice http', url, r.status); continue; }
      const text = await r.text();
      // Naive: if it looks like JSON with a text field, return it.
      try {
        const j = JSON.parse(text);
        const ans = j.text || j.answer || j.response || (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
        if (ans) return { answer: String(ans), via: 'http', url };
      } catch {
        if (text.length > 40) return { answer: text.slice(0, 8000), via: 'http', url };
      }
    } catch (e) {
      log('alice http miss', url, e.message);
    }
  }
  return null;
}

export async function aliceStatus() {
  return {
    provider: 'alice',
    has_cgi_cookie: !!(process.env.YANDEX_CGI || process.env.ALICE_YANDEX_CGI),
    http_path: 'unverified community reverse (Yandex_CGI cookie); Safari is the default',
    safari: 'open alice.yandex.ru once; basic mode often works anonymous, Pro needs a Yandex login',
  };
}
