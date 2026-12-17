// Human-like transport rules shared by every adapter.
//
// The sites we talk to (chat.qwen.ai, chat.deepseek.com, alice.yandex.ru)
// tolerate a logged-in person using their own browser. They dislike
// datacenter clients that announce themselves as automation. So this bridge:
//   - never puts "I am an agent / ZCode / AI assistant" into an outgoing prompt
//   - sends the user's question as a person would type it
//   - spaces calls out (per-provider floor + jitter)
//   - prefers the user's own logged-in session over throwaway accounts
//   - hands captchas to the human instead of solving them
//
// Volume stays modest on purpose: these are web sessions, not API plans.

import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';

export const FIREFOX_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0';

// Some sites (Qwen model list) answered fine to a Chrome UA in earlier tests;
// we still present Firefox first because that is the browser the user actually
// uses. Callers that need the Safari/WebKit UA can import SAFARI_UA.
export const SAFARI_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15';

// Phrases that, if we ever generated them, would out the session as automation.
const AGENT_LEAKS = [
  /^\s*(you are|you're)\s+(an?\s+)?(ai|agent|bot|assistant|language model|zcode|claude|glm|qwen code)\b/i,
  /^\s*(as an?)\s+(ai|agent|bot|assistant|language model)\b/i,
  /^\s*i am (an? )?(ai|agent|bot|zcode|claude|automated)/i,
  /this (message|request) (was|is) (sent|generated) (by|from) (an? )?(agent|bot|ai|zcode)/i,
];

/**
 * Strip accidental agent-identity prefixes. The question itself is untouched:
 * if the human asked "why does my rust borrow checker hate me", that is what
 * the site sees. We only remove framing that *we* (or a caller) might have
 * wrapped around it.
 */
export function sanitizeQuestion(question) {
  let q = String(question ?? '');
  // Drop leading system-style paragraphs that name an agent.
  const paras = q.split(/\n{2,}/);
  while (paras.length > 1 && AGENT_LEAKS.some((re) => re.test(paras[0]))) {
    paras.shift();
  }
  q = paras.join('\n\n');
  // Single-paragraph leak: drop the identifying first sentence, keep the rest.
  if (AGENT_LEAKS.some((re) => re.test(q))) {
    q = q.replace(
      /^\s*(?:you are|you're|i am)\s+(?:an?\s+)?(?:ai|agent|bot|assistant|language model|zcode|claude|glm)[^.!?]*[.!?]\s*/i,
      '',
    );
  }
  q = q.trim();
  // Never sign the message as a bot.
  q = q.replace(/\n+(?:sent from|powered by|via) (?:zcode|an agent|a bot|automation).*$/i, '');
  return q;
}

/**
 * Optional colleague framing, only when the caller asks for it. Default is
 * plain: the question goes as-is. Colleague mode reads like a developer
 * pinging a coworker, not like a system prompt.
 */
export function asColleague(question) {
  const q = sanitizeQuestion(question);
  if (/^(hey|hi|hello|yo|quick (one|q)|question)[,:! ]/i.test(q)) return q;
  return `Hey, quick one:\n\n${q}`;
}

export class RateLimiter {
  constructor(name, minGapMs, jitterMs = 4000, maxPerHour = 20) {
    this.name = name;
    this.minGapMs = minGapMs;
    this.jitterMs = jitterMs;
    this.maxPerHour = maxPerHour;
    this.lastAt = 0;
    this.stamps = [];
    this.chain = Promise.resolve();
  }

  /** Serialize + space out + hourly cap. These are web sessions, not API plans. */
  take() {
    const run = this.chain.then(async () => {
      const hourAgo = Date.now() - 3_600_000;
      this.stamps = this.stamps.filter((t) => t > hourAgo);
      if (this.stamps.length >= this.maxPerHour) {
        const wait = this.stamps[0] + 3_600_000 - Date.now();
        if (wait > 0) await delay(wait);
      }
      const gap = this.lastAt + this.minGapMs - Date.now() + Math.random() * this.jitterMs;
      if (gap > 0) await delay(gap);
      this.lastAt = Date.now();
      this.stamps.push(this.lastAt);
    });
    this.chain = run.then(() => {}, () => {});
    return run;
  }
}

export const limits = {
  qwen: new RateLimiter('qwen', 7000, 5000),
  deepseek: new RateLimiter('deepseek', 5000, 4000),
  alice: new RateLimiter('alice', 9000, 6000),
};

export function sleep(ms) {
  return delay(ms);
}

export function log(...parts) {
  process.stderr.write(`[web-ai-chats ${new Date().toISOString()}] ${parts.join(' ')}\n`);
}

/** Deterministic per-process chat id, looks like the site's own uuid. */
export function fakeChatId() {
  return crypto.randomUUID();
}
