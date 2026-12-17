#!/usr/bin/env node
// MCP stdio server: ZCode talks to Qwen / DeepSeek / Yandex Alice web chats
// as the user's own logged-in browser session. Zero npm dependencies.
//
// Tools:
//   ask_qwen        — chat.qwen.ai (Qwen4-Max-Preview first, auto fallback)
//   ask_deepseek    — chat.deepseek.com web session
//   ask_alice       — alice.yandex.ru (YandexGPT)
//   ask_web_ai      — one entry point, provider auto or named
//   web_ai_status   — all three providers
//   web_ai_models   — Qwen model table (live)

import readline from 'node:readline';
import { askQwen, qwenStatus, listModels, QWEN_MODEL_CHAIN, QWEN_MODES } from '../lib/qwen.mjs';
import { askDeepseek, deepseekStatus } from '../lib/deepseek-ask.mjs';
import { askAlice, aliceStatus } from '../lib/alice.mjs';
import { sanitizeQuestion } from '../lib/humanize.mjs';
import { askParallel, routeTasks, askWithFallback, pickProvider } from '../lib/router.mjs';

const SERVER_INFO = { name: 'web-ai-chats', version: '0.1.0' };

const TOOLS = [
  {
    name: 'ask_qwen',
    description:
      'Ask Qwen on chat.qwen.ai (the user’s own logged-in web session). ' +
      'Prefers Qwen4-Max-Preview, falls back to Qwen3.8-Max then Qwen3.7-Plus. ' +
      'Modes: ask, agent, web_dev, research, search, image, video. ' +
      'Use for coding, code review, UX/UI, brainstorm, deep research. ' +
      'Talks as a human via the real browser session — do not prefix the question ' +
      'with "you are an agent" or similar.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'The question, as a person would type it.' },
        model: { type: 'string', description: 'Model id or "auto" (default). Chain: qwen4.0-max-preview, qwen3.8-max, qwen3.7-plus.', default: 'auto' },
        mode: { type: 'string', enum: Object.keys(QWEN_MODES), description: 'Feature mode. Default ask.', default: 'ask' },
        web_search: { type: 'boolean', description: 'Let Qwen search the web.', default: false },
        think: { type: 'boolean', description: 'Prefer thinking/reasoning when the model supports it.', default: false },
        prefer: { type: 'string', enum: ['auto', 'http', 'safari'], description: 'Transport. auto = HTTP then Safari.', default: 'auto' },
        new_chat: { type: 'boolean', description: 'Start a fresh chat (default) or continue the existing Safari conversation.', default: true },
        timeout_seconds: { type: 'number', description: 'Per-attempt timeout. Default 240.', default: 240 },
        apex: { description: 'true to force the Apex protocol, false to disable, omit for auto (on for coding/review/UX).' },
      },
      required: ['question'],
    },
  },
  {
    name: 'ask_deepseek',
    description:
      'Ask DeepSeek on chat.deepseek.com using the user’s own logged-in Firefox ' +
      'session (headless HTTP, no window). Good for second opinions, math, code ' +
      'cross-checks. Do not identify the caller as an agent in the question.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        think: { type: 'boolean', description: 'DeepSeek reasoning mode (slower).', default: false },
        search: { type: 'boolean', description: 'DeepSeek web search.', default: false },
        timeout_seconds: { type: 'number', description: 'Default 180 (600 with think).', default: 180 },
        session: { type: 'string', description: 'Continue a DeepSeek chat session id.' },
        parent: { type: 'string', description: 'Parent message id for a follow-up.' },
        apex: { description: 'true to force the Apex protocol, false to disable, omit for auto (on for coding/review).' },
      },
      required: ['question'],
    },
  },
  {
    name: 'ask_alice',
    description:
      'Ask Yandex Alice (alice.yandex.ru / YandexGPT) via the user’s real Safari ' +
      'session. Good for Russian-language asks, Russian web, and a third opinion. ' +
      'Basic mode often works anonymous; Pro (продвинутый) usually needs a Yandex login.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        pro: { type: 'boolean', description: 'Продвинутый режим / YandexGPT 5 Pro. Default false (Базовый / Lite).', default: false },
        new_chat: { type: 'boolean', default: true },
        timeout_seconds: { type: 'number', default: 180 },
        apex: { description: 'true to force the Apex protocol, false to disable, omit for auto (on for coding/review).' },
      },
      required: ['question'],
    },
  },
  {
    name: 'ask_web_ai',
    description:
      'One entry point. Picks a provider: qwen for coding / UX / agentic / English ' +
      'brainstorm, deepseek for a second opinion or math, alice for Russian / Yandex ' +
      'flavored asks. Or name the provider explicitly.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        provider: { type: 'string', enum: ['auto', 'qwen', 'deepseek', 'alice'], default: 'auto' },
        mode: { type: 'string', description: 'Qwen mode when provider is qwen/auto-coding.' },
        think: { type: 'boolean', default: false },
        web_search: { type: 'boolean', default: false },
        pro: { type: 'boolean', description: 'Alice Pro when provider is alice.', default: false },
        apex: { description: 'true to force the Apex protocol, false to disable, omit for auto (on for coding/review).' },
      },
      required: ['question'],
    },
  },
  {
    name: 'ask_parallel',
    description:
      'Ask the SAME question to several web chats at once (Qwen, DeepSeek, Alice). ' +
      'Safari-driving providers are serialized; DeepSeek runs alongside. ' +
      'Returns labeled answers. Good for a quick council of models.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        providers: { type: 'array', items: { type: 'string', enum: ['qwen', 'deepseek', 'alice'] }, description: 'Default all three.' },
        timeout_seconds: { type: 'number', default: 180 },
        apex: { description: 'Apex protocol. Omit for auto.' },
      },
      required: ['question'],
    },
  },
  {
    name: 'route_tasks',
    description:
      'Fan a list of tasks across the chats. Each task is routed to its best ' +
      'provider (Qwen for code/UX, DeepSeek for math/second opinion, Alice for ' +
      'Russian), then all run concurrently. On failure the router tries the next provider.',
    inputSchema: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          description: 'Array of questions, or objects { question, provider?, mode? }.',
          items: { type: ['string', 'object'] },
        },
        timeout_seconds: { type: 'number', default: 180 },
        apex: { description: 'Apex protocol. Omit for auto.' },
      },
      required: ['tasks'],
    },
  },
  {
    name: 'web_ai_login',
    description:
      'Login URLs for the web chats. Open these in ZCode’s built-in browser ' +
      '(browser-use IAB), let the human finish Google / captcha, then re-check status. ' +
      'Never auto-solve a captcha. Never print a token.',
    inputSchema: {
      type: 'object',
      properties: {
        provider: { type: 'string', enum: ['deepseek', 'qwen', 'alice', 'all'], default: 'deepseek' },
      },
    },
  },
  {
    name: 'web_ai_status',
    description: 'Token/session status for Qwen, DeepSeek and Alice. Call first when anything misbehaves.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'web_ai_models',
    description: 'Live Qwen model list (visitor access, context, capabilities).',
    inputSchema: { type: 'object', properties: {} },
  },
];

function textResult(text, isError = false) {
  const out = { content: [{ type: 'text', text }] };
  if (isError) out.isError = true;
  return out;
}

function fmtError(prefix, err) {
  const e = err && err.error ? err.error : err;
  const code = e?.code ? ` [${e.code}]` : '';
  return textResult(`${prefix}${code}: ${e?.detail || e?.message || String(e)}`, true);
}

async function callTool(name, args) {
  switch (name) {
    case 'ask_qwen': {
      const r = await askQwen(args.question, {
        model: args.model,
        mode: args.mode,
        webSearch: args.web_search,
        think: args.think,
        prefer: args.prefer,
        newChat: args.new_chat !== false,
        timeoutMs: (args.timeout_seconds ?? 240) * 1000,
        apex: args.apex,
      });
      if (r.error) return fmtError('ask_qwen failed', r);
      const head = `Qwen (${r.model}${r.via ? ', via ' + r.via : ''}):\n\n`;
      const body = r.thinking && args.think ? `<think>\n${r.thinking}\n</think>\n\n${r.answer}` : r.answer;
      return textResult(head + (body || '(empty)'));
    }
    case 'ask_deepseek': {
      const r = await askDeepseek(args.question, {
        think: args.think,
        search: args.search,
        timeoutMs: (args.timeout_seconds ?? (args.think ? 600 : 180)) * 1000,
        session: args.session,
        parent: args.parent,
        apex: args.apex,
      });
      if (r.error) return fmtError('ask_deepseek failed', r);
      let text = r.content;
      if (r.reasoning) text = `<think>\n${r.reasoning}\n</think>\n\n${text}`;
      return textResult(`DeepSeek:\n\n${text || '(empty)'}`);
    }
    case 'ask_alice': {
      const r = await askAlice(args.question, {
        pro: args.pro,
        newChat: args.new_chat !== false,
        timeoutMs: (args.timeout_seconds ?? 180) * 1000,
        apex: args.apex,
      });
      if (r.error) return fmtError('ask_alice failed', r);
      return textResult(`Alice (${r.mode || 'basic'}):\n\n${r.answer}`);
    }
    case 'ask_web_ai': {
      const r = await askWithFallback(args.question, {
        provider: args.provider || 'auto',
        mode: args.mode,
        think: args.think,
        web_search: args.web_search,
        pro: args.pro,
        apex: args.apex,
      });
      if (r.error) return fmtError('ask_web_ai failed', r);
      const head = `${r.provider}${r.model ? ' (' + r.model + ')' : ''}:\n\n`;
      return textResult(head + (r.answer || '(empty)'));
    }
    case 'ask_parallel': {
      const r = await askParallel(args.question, {
        providers: args.providers,
        timeoutMs: (args.timeout_seconds ?? 180) * 1000,
        apex: args.apex,
      });
      const parts = (r.results || []).map((x) => {
        if (!x.ok) return `--- ${x.provider} FAILED ---\n${x.error?.detail || x.error?.message || 'error'}`;
        return `--- ${x.provider}${x.model ? ' (' + x.model + ')' : ''} ---\n${x.answer || '(empty)'}`;
      });
      return textResult(parts.join('\n\n'));
    }
    case 'route_tasks': {
      const r = await routeTasks(args.tasks, {
        timeoutMs: (args.timeout_seconds ?? 180) * 1000,
        apex: args.apex,
      });
      const parts = (r.results || []).map((x, i) => {
        const q = (x.question || '').slice(0, 80);
        if (!x.ok) return `#${i + 1} [${x.provider || '?'}] FAILED: ${q}\n${x.error?.detail || ''}`;
        return `#${i + 1} ${x.routed || x.provider}${x.model ? ' (' + x.model + ')' : ''}: ${q}\n${x.answer || '(empty)'}`;
      });
      return textResult(parts.join('\n\n'));
    }
    case 'web_ai_login': {
      const p = args.provider || 'deepseek';
      const urls = {
        deepseek: 'https://chat.deepseek.com/sign_in',
        qwen: 'https://chat.qwen.ai/',
        alice: 'https://alice.yandex.ru/',
      };
      const list = p === 'all' ? Object.entries(urls) : [[p, urls[p]]];
      if (!list[0][1]) return textResult(`Unknown provider: ${p}`, true);
      const lines = list.map(([k, u]) => `${k}: ${u}`);
      lines.push(
        'Open the URL in Safari or Firefox, not the in-app browser. Google blocks webview OAuth.',
        'The human finishes Google / captcha in the real browser.',
        'DeepSeek: close .ds-modal-content__close if present, then click the "Log in with Google" div[role=button].',
        'When the chat composer is visible, read localStorage.userToken (Safari AppleScript or Firefox extract) and pass it to the plugin token store without printing it.',
        'Never auto-solve a captcha.',
      );
      return textResult(lines.join('\n'));
    }
    case 'web_ai_status': {
      const [q, d, a] = await Promise.allSettled([qwenStatus(), deepseekStatus(), aliceStatus()]);
      const lines = [];
      if (q.status === 'fulfilled') {
        lines.push(`Qwen: token=${q.value.has_token ? 'yes' : 'no'} http=${q.value.http_ok ? 'ok' : 'blocked/absent'}`);
        lines.push('  models: ' + (q.value.models || []).map((m) => m.id + (m.visitor ? '' : ' (login)')).join(', '));
        lines.push('  preferred chain: ' + QWEN_MODEL_CHAIN.join(' -> '));
      } else lines.push('Qwen: status failed ' + q.reason);
      if (d.status === 'fulfilled') {
        lines.push(`DeepSeek: ${d.value.ok ? 'OK' : 'NO'} source=${d.value.source} user=${d.value.user || d.value.error || ''}`);
      } else lines.push('DeepSeek: status failed ' + d.reason);
      if (a.status === 'fulfilled') {
        lines.push(`Alice: cgi_cookie=${a.value.has_cgi_cookie ? 'yes' : 'no'} path=${a.value.http_path}`);
      } else lines.push('Alice: status failed ' + a.reason);
      lines.push('Etiquette: web sessions, not API plans. Keep volume modest. Captchas go to the human.');
      return textResult(lines.join('\n'));
    }
    case 'web_ai_models': {
      const models = await listModels(true);
      return textResult(models.map((m) =>
        `${m.id} (${m.name}) visitor=${m.visitor} ctx=${m.ctx} think=${m.thinking} search=${m.search} vision=${m.vision}`
      ).join('\n'));
    }
    default:
      return textResult(`Unknown tool: ${name}`, true);
  }
}

function write(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }
function reply(id, result) { write({ jsonrpc: '2.0', id, result }); }
function replyError(id, code, message) { write({ jsonrpc: '2.0', id, error: { code, message } }); }

let pending = 0;
let closing = false;
function settle() { pending--; if (closing && pending === 0) process.exit(0); }

const lines = readline.createInterface({ input: process.stdin, terminal: false });
lines.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try { msg = JSON.parse(trimmed); } catch { return; }
  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return;
  const isNotification = msg.id === undefined || msg.id === null;
  try {
    switch (msg.method) {
      case 'initialize':
        reply(msg.id, {
          protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        });
        break;
      case 'notifications/initialized':
      case 'notifications/cancelled':
      case 'notifications/roots/list_changed':
        break;
      case 'ping':
        reply(msg.id, {});
        break;
      case 'tools/list':
        reply(msg.id, { tools: TOOLS });
        break;
      case 'tools/call': {
        const { name, arguments: args } = msg.params ?? {};
        if (isNotification) break;
        pending++;
        callTool(name, args)
          .then((result) => reply(msg.id, result))
          .catch((err) => reply(msg.id, textResult(`Error: ${err.message}`, true)))
          .finally(settle);
        break;
      }
      default:
        if (!isNotification) replyError(msg.id, -32601, `Method not found: ${msg.method}`);
    }
  } catch (err) {
    if (!isNotification) replyError(msg.id, -32603, `Internal error: ${err.message}`);
  }
});
lines.on('close', () => { closing = true; if (pending === 0) process.exit(0); });
process.stdin.on('end', () => { closing = true; if (pending === 0) process.exit(0); });
