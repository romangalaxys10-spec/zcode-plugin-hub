// Smart router: one question to the right chat, or a batch of tasks fanned
// across the chats we have. Safari-driving adapters (Qwen, Alice) share one
// browser, so they are serialized. DeepSeek is pure HTTP and runs alongside.
//
// Routing rules (question text, no agent identity added):
//   Russian / Yandex-flavored        → alice
//   math / prove / second opinion    → deepseek
//   coding, UX, review, agent, research → qwen (Qwen4 first)
//   fallback                          → qwen
//
// Parallel strategies:
//   'split'    — each task goes to its best provider, all run at once
//   'council'  — the same question to every live provider, answers labeled
//   'fallback' — best provider first; on failure try the next

import { sanitizeQuestion, log } from './humanize.mjs';
import { askQwen } from './qwen.mjs';
import { askDeepseek } from './deepseek-ask.mjs';
import { askAlice } from './alice.mjs';

const RU = /[а-яё]/i;
const CODING = /\b(code|bug|refactor|typescript|javascript|python|rust|go|java|c\+\+|css|html|react|vue|svelte|api|sql|regex|algorithm|race condition|ux|ui|design system|accessibility|perf|memory leak|test|review|architecture|schema|migration|docker|k8s|swift|kotlin|auth|security|компонент|верстка|фронтенд)\b/i;
const UI_REVIEW = /\b(ux|ui|design|a11y|accessibility|layout|component|dashboard|css|figma|polish|визуал|верстк)\b/i;
const MATH = /\b(prove|theorem|integral|уравнение|доказать|матан|derivative|probability|combinatoric|number theory)\b/i;
const SECOND = /\b(second opinion|cross-check|другое мнение|сравни|what would .* say)\b/i;
const RESEARCH = /\b(deep research|research|обзор|market|competitor|find papers|собери факты)\b/i;

export function pickProvider(question) {
  const q = String(question || '');
  if (RU.test(q) && !CODING.test(q)) return 'alice';
  if (SECOND.test(q) || (MATH.test(q) && !CODING.test(q))) return 'deepseek';
  if (CODING.test(q) || RESEARCH.test(q)) return 'qwen';
  return 'qwen';
}

const FALLBACK_ORDER = {
  qwen: ['qwen', 'deepseek', 'alice'],
  deepseek: ['deepseek', 'qwen', 'alice'],
  alice: ['alice', 'qwen', 'deepseek'],
};

function callProvider(provider, question, opts = {}) {
  const q = sanitizeQuestion(question);
  const apex = opts.apex;
  if (provider === 'qwen') {
    // Code review / UX goes to Qwen4 in web_dev. Other coding stays ask.
    let mode = opts.mode;
    if (!mode) {
      if (RESEARCH.test(q)) mode = 'research';
      else if (UI_REVIEW.test(q) || /review/i.test(q)) mode = 'web_dev';
      else mode = 'ask';
    }
    return askQwen(q, {
      mode,
      webSearch: opts.web_search,
      think: opts.think,
      apex,
      timeoutMs: opts.timeoutMs,
      newChat: opts.new_chat !== false,
    });
  }
  if (provider === 'deepseek') {
    return askDeepseek(q, {
      think: opts.think,
      search: opts.search ?? opts.web_search,
      apex,
      timeoutMs: opts.timeoutMs,
    });
  }
  if (provider === 'alice') {
    return askAlice(q, {
      pro: opts.pro,
      apex,
      timeoutMs: opts.timeoutMs,
      newChat: opts.new_chat !== false,
    });
  }
  return Promise.resolve({ error: { code: 'BAD_PROVIDER', detail: provider } });
}

function label(provider, r) {
  if (r.error) return { provider, ok: false, error: r.error };
  const model = r.model || r.mode || '';
  const text = r.answer || r.content || '';
  return { provider, ok: true, model, via: r.via, answer: text, reasoning: r.reasoning || undefined };
}

/** Same question to several providers, in parallel (Safari serialized). */
export async function askParallel(question, {
  providers = ['qwen', 'deepseek', 'alice'],
  timeoutMs = 180000,
  apex = 'auto',
} = {}) {
  const uniq = [...new Set(providers)].filter((p) => ['qwen', 'deepseek', 'alice'].includes(p));
  const jobs = uniq.map(async (p) => {
    try {
      const r = await Promise.race([
        callProvider(p, question, { apex, timeoutMs }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs + 5000)),
      ]);
      return label(p, r);
    } catch (e) {
      return { provider: p, ok: false, error: { code: 'THROW', detail: e.message } };
    }
  });
  const results = await Promise.all(jobs);
  return { strategy: 'parallel', question: sanitizeQuestion(question), results };
}

/** Each task goes to its best provider. Tasks run concurrently. */
export async function routeTasks(tasks, {
  timeoutMs = 180000,
  apex = 'auto',
} = {}) {
  const list = (Array.isArray(tasks) ? tasks : [tasks]).map((t) =>
    typeof t === 'string' ? { question: t } : (t || {}),
  ).filter((t) => t.question);
  const jobs = list.map(async (task) => {
    const preferred = task.provider || pickProvider(task.question);
    try {
      const r = await Promise.race([
        callProvider(preferred, task.question, { ...task, apex, timeoutMs }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs + 5000)),
      ]);
      return { ...label(preferred, r), question: task.question, routed: preferred };
    } catch (e) {
      // Fallback once, next provider in the order.
      const next = FALLBACK_ORDER[preferred]?.find((p) => p !== preferred);
      if (!next) {
        return { provider: preferred, ok: false, question: task.question, error: { code: 'THROW', detail: e.message } };
      }
      log(`router: ${preferred} failed (${e.message}); trying ${next}`);
      try {
        const r = await callProvider(next, task.question, { ...task, apex, timeoutMs });
        return { ...label(next, r), question: task.question, routed: next, fallback_from: preferred };
      } catch (e2) {
        return { provider: preferred, ok: false, question: task.question, error: { code: 'THROW', detail: e2.message } };
      }
    }
  });
  const results = await Promise.all(jobs);
  return { strategy: 'split', results };
}

/** Best provider, then the next on failure. */
export async function askWithFallback(question, { provider = 'auto', ...opts } = {}) {
  const preferred = provider === 'auto' ? pickProvider(question) : provider;
  const order = FALLBACK_ORDER[preferred] || FALLBACK_ORDER.qwen;
  const errors = [];
  for (const p of order) {
    try {
      const r = await callProvider(p, question, { ...opts, provider: p });
      if (!r.error) return { ...label(p, r), routed: p };
      errors.push(`${p}: ${r.error.code || ''} ${r.error.detail || ''}`.slice(0, 160));
    } catch (e) {
      errors.push(`${p}: ${e.message}`);
    }
  }
  return { error: { code: 'ALL_FAILED', detail: errors.join(' | ') } };
}
