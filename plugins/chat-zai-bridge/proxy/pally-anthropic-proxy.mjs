#!/usr/bin/env node
/* Pally MCP -> Anthropic Messages provider for ZCode.
 * POST /v1/messages (stream + non-stream) -> MCP tools/call on agent.pally.com.
 * Tokens: ~/.config/pally-mcp/tokens.json (created by pally-auth.mjs); refreshes on 401. */
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const PORT = +(process.env.PALLY_PROXY_PORT || 8488);
const MCP = process.env.PALLY_MCP_URL || 'https://agent.pally.com/mcp';
const TOKENS = process.env.PALLY_TOKENS || join(homedir(), '.config', 'pally-mcp', 'tokens.json');
const MOCK = process.env.PALLY_PROXY_EXECUTOR === 'mock';
const log = (...a) => process.stdout.write(`[pally-proxy ${new Date().toISOString()}] ${a.join(' ')}\n`);

let tokens = null;
try { tokens = JSON.parse(readFileSync(TOKENS, 'utf8')); } catch {}
const saveTokens = () => { try { mkdirSync(join(TOKENS, '..'), { recursive: true }); writeFileSync(TOKENS, JSON.stringify(tokens, null, 2), { mode: 0o600 }); } catch {} };

let sessionId = null, tools = null, toolsAt = 0, serverInfo = null;

async function mcp(method, params, opts = {}) {
  if (!tokens || !tokens.access_token) throw Object.assign(new Error('no Pally token. Run: node ' + join(import.meta.dirname || '.', 'pally-auth.mjs')), { code: 'AUTH' });
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${tokens.access_token}` };
  if (sessionId) headers['Mcp-Session-Id'] = sessionId;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), opts.timeoutMs || 240000);
  try {
    const r = await fetch(MCP, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: Math.floor(Math.random() * 1e9), method, params: params || {} }), signal: ctl.signal });
    const sid = r.headers.get('mcp-session-id');
    if (sid) sessionId = sid;
    if (r.status === 401 && tokens.refresh_token && !opts._retried) {
      const rr = await fetch('https://agent.pally.com/mcp/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: 'mYCVA7LTt6FkrhBVySGO2uNOmzIJ361I0dwBTFUx5hU' }) });
      if (rr.ok) { tokens = { ...tokens, ...(await rr.json()) }; saveTokens(); return mcp(method, params, { ...opts, _retried: true }); }
      throw Object.assign(new Error('Pally token expired; re-run pally-auth.mjs'), { code: 'AUTH' });
    }
    const ct = r.headers.get('content-type') || '';
    const txt = await r.text();
    let payload = null;
    if (ct.includes('text/event-stream')) {
      for (const line of txt.split('\n')) if (line.startsWith('data: ')) { try { payload = JSON.parse(line.slice(6)); } catch {} }
    } else { try { payload = JSON.parse(txt); } catch {} }
    if (!r.ok) throw Object.assign(new Error(`MCP ${method} -> HTTP ${r.status} ${txt.slice(0, 200)}`), { code: 'MCP_HTTP_' + r.status });
    if (payload && payload.error) throw Object.assign(new Error(`MCP ${method} error: ${JSON.stringify(payload.error).slice(0, 200)}`), { code: 'MCP_ERROR' });
    return payload && payload.result;
  } finally { clearTimeout(t); }
}
async function ensureSession() {
  if (serverInfo) return;
  const res = await mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'zcode-pally-bridge', version: '0.1.0' } });
  serverInfo = res && res.serverInfo;
  try { await mcp('notifications/initialized', {}); } catch {}
  log('session up with', serverInfo && (serverInfo.title || serverInfo.name));
}
async function listTools() {
  if (tools && Date.now() - toolsAt < 600000) return tools;
  await ensureSession();
  const res = await mcp('tools/list', {});
  tools = (res && res.tools) || [];
  toolsAt = Date.now();
  log('tools:', tools.map((t) => t.name).join(', '));
  return tools;
}
function pickTool(tools) {
  const chatRe = /chat|ask|message|converse|talk|agent|pally|prompt/i;
  const pref = tools.filter((t) => chatRe.test(t.name) || chatRe.test(t.description || ''));
  const pool = pref.length ? pref : tools.filter((t) => !/^(delete|remove|destroy|update|set|create)/i.test(t.name));
  return (pool[0] || tools[0]) || null;
}
function clamp8k(text) {
  const LIMIT = 7900; // Pally's hard limit is 8000; leave headroom for the marker
  if (text.length <= LIMIT) return text;
  const marker = '\n\n[... middle truncated to fit Pally 8000-char limit ...]\n\n';
  const tailLen = LIMIT - 1800 - marker.length;
  return text.slice(0, 1800) + marker + text.slice(-tailLen);
}
function buildArgs(tool, text) {
  const props = (tool.inputSchema && tool.inputSchema.properties) || {};
  const keys = Object.keys(props);
  const strKeys = keys.filter((k) => (props[k].type === 'string') || (Array.isArray(props[k].type) && props[k].type.includes('string')));
  const named = strKeys.find((k) => /^(message|prompt|query|text|input|question|q|content)$/i.test(k)) || strKeys[0];
  if (named) return { [named]: clamp8k(text) };
  if (keys.length === 0) return {};
  return { [keys[0]]: text };
}
const RELAY_DIR = process.env.PALLY_RELAY_DIR || join(homedir(), '.config', 'pally-mcp', 'relay');
const RELAY_BASE = process.env.PALLY_RELAY_BASE || ''; // opt-in public base URL, e.g. https://xyz.tunnel.dev
const droppedImages = [];
function textOf(c) {
  if (typeof c === 'string') return c;
  return (c || []).map((b) => {
    if (b.type === 'text') return b.text;
    if (b.type === 'image' || b.type === 'document') {
      const kind = b.type === 'image' ? 'image' : 'document';
      const src = b.source || {};
      let size = 0, note = kind;
      if (src.type === 'base64' && src.data) {
        size = Math.round(src.data.length * 0.75 / 1024);
        const hash = createHash('sha1').update(src.data).digest('hex').slice(0, 12);
        const ext = (src.media_type || 'image/png').split('/')[1] || 'png';
        try {
          mkdirSync(RELAY_DIR, { recursive: true });
          const f = join(RELAY_DIR, `${hash}.${ext}`);
          if (!existsSync(f)) writeFileSync(f, Buffer.from(src.data, 'base64'));
          droppedImages.push(RELAY_BASE ? `${RELAY_BASE}/${hash}.${ext}` : `${f} (local only)`);
          note = `${kind} ${src.media_type || ''} ~${size}KB`;
        } catch {}
      } else if (src.url) { droppedImages.push(src.url); note = `${kind} url`; }
      return `[${note.toUpperCase()} OMITTED: the Pally MCP tool carries text only, so this ${kind} could not be delivered]`;
    }
    if (b.type === 'tool_use') return `Tool call: ${b.name}(${JSON.stringify(b.input || {})})`;
    if (b.type === 'tool_result') return `Tool result: ${typeof b.content === 'string' ? b.content : JSON.stringify(b.content || '')}`;
    return '';
  }).filter(Boolean).join('\n');
}
function transcript(req) {
  const sys = typeof req.system === 'string' ? req.system : (req.system || []).map((b) => b.text || '').join('\n');
  droppedImages.length = 0;
  const turns = (req.messages || []).map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${textOf(m.content)}`);
  return (sys ? `Instructions for the assistant: ${sys}\n\n` : '') + turns.join('\n\n');
}
const uploadCache = new Map();
async function uploadToPublic(localPath) {
  if (uploadCache.has(localPath)) return uploadCache.get(localPath);
  const url = await new Promise((resolve) => {
    let p;
    try { p = spawn('/usr/bin/curl', ['-sS', '-m', '60', '-F', 'reqtype=fileupload', '-F', 'time=1h', '-F', `fileToUpload=@${localPath}`, 'https://litterbox.catbox.moe/resources/internals/api.php'], { stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { return resolve(null); }
    let o = '';
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} resolve(null); }, 65000);
    p.stdout.on('data', (d) => { o += d; });
    p.on('close', () => { clearTimeout(t); const u = o.trim(); resolve(u.startsWith('http') ? u : null); });
    p.on('error', () => { clearTimeout(t); resolve(null); });
  });
  if (url) uploadCache.set(localPath, url);
  return url;
}
async function resolveAttachments() {
  if (!droppedImages.length) return '';
  const entries = [];
  for (const d of droppedImages) {
    if (d.startsWith('/')) {
      const url = await uploadToPublic(d.split(' ')[0]);
      entries.push(url ? `${d.split(' ')[0]} -> ${url}` : `${d} (upload failed; unreachable)`);
    } else entries.push(d);
  }
  return `\n\n[Image attachments in this conversation (public temporary links, 1h expiry): ${entries.join('; ')}. Fetch them if you need to see them.]`;
}
const estTokens = (s) => Math.ceil((s || '').length / 4);
function sse(res, ev, data) { res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); }

async function handleMessages(reqBody, res) {
  const requested = String(reqBody.model || 'pally-agent');
  const text = transcript(reqBody);
  let attachNote = '';
  try { attachNote = await resolveAttachments(); } catch (e) { log('attachment upload failed:', e.message); }
  if (reqBody.stream) res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const ping = setInterval(() => { try { if (reqBody.stream) sse(res, 'ping', { type: 'ping' }); } catch {} }, 15000);
  let out = '', toolName = null;
  try {
    if (MOCK) out = 'PALLY-MOCK ' + text.slice(0, 20);
    else {
      const all = await listTools();
      const tool = pickTool(all);
      toolName = tool ? tool.name : null;
      if (!tool) throw Object.assign(new Error('Pally exposes no tools'), { code: 'NO_TOOL' });
      log(`REQ -> tool ${tool.name} (${text.length} chars)`);
      const result = await mcp('tools/call', { name: tool.name, arguments: buildArgs(tool, clamp8k(text + attachNote)) }, { timeoutMs: 240000 });
      out = ((result && result.content) || []).map((c) => c.text || '').join('\n').trim() || (result && result.structuredContent ? JSON.stringify(result.structuredContent) : '');
      const relayIdx = out.search(/^Relay note[^\n]*$/im);
      if (relayIdx > 0) out = out.slice(0, relayIdx).trim();
      if (result && result.isError) out = 'Pally tool error: ' + out;
    }
  } catch (e) {
    clearInterval(ping);
    const msg = `Pally provider error: ${e.message}`;
    log('ERROR', e.code || '', msg.slice(0, 140));
    if (reqBody.stream) {
      sse(res, 'message_start', { type: 'message_start', message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [], model: requested, stop_reason: null, stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 } } });
      sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: msg } });
      sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
      sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: estTokens(msg) } });
      sse(res, 'message_stop', { type: 'message_stop' });
    } else {
      if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [{ type: 'text', text: msg }], model: requested, stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: estTokens(msg) } }));
    }
    return res.end();
  }
  clearInterval(ping);
  const full = out || '(empty answer)';
  if (reqBody.stream) {
    sse(res, 'message_start', { type: 'message_start', message: { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [], model: requested, stop_reason: null, stop_sequence: null, usage: { input_tokens: estTokens(text), output_tokens: 0 } } });
    // honest thinking block: what actually happened while waiting for Pally
    sse(res, 'content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } });
    sse(res, 'content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: `Relayed to the Pally agent (${toolName || 'message_pally'}, ${text.length} chars in). Awaiting its reply...` } });
    sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 });
    // paced incremental text: code and prose stream into ZCode in small deltas
    sse(res, 'content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } });
    const CH = Math.max(60, Math.ceil(full.length / 40)); // cap total pacing at ~40 x 35ms = 1.4s
    for (let i = 0; i < full.length; i += CH) {
      sse(res, 'content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: full.slice(i, i + CH) } });
      await new Promise((r) => setTimeout(r, 35));
    }
    sse(res, 'content_block_stop', { type: 'content_block_stop', index: 1 });
    sse(res, 'message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: estTokens(out) } });
    sse(res, 'message_stop', { type: 'message_stop' });
    res.end();
  } else {
    if (!res.headersSent) res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: blocks, model: requested, stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: estTokens(text), output_tokens: estTokens(out) } }));
  }
  log(`OK ${out.length}B`);
}

createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];
  try {
    if (req.method === 'GET' && (url === '/healthz' || url === '/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: true, authed: !!(tokens && tokens.access_token), tools: tools ? tools.map((t) => t.name) : null })); }
    if (req.method === 'GET' && url.startsWith('/relay/')) {
      const f = join(RELAY_DIR, url.slice('/relay/'.length).replace(/[^a-zA-Z0-9.]/g, ''));
      if (existsSync(f)) { const ext = f.split('.').pop(); res.writeHead(200, { 'Content-Type': ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'application/octet-stream' }); return res.end(readFileSync(f)); }
      res.writeHead(404).end(); return;
    }
    if (req.method === 'GET' && url === '/v1/models') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'pally-agent', display_name: 'Pally Agent' }] })); }
    if (req.method === 'POST' && (url === '/v1/messages' || url === '/messages')) {
      let body = '';
      for await (const ch of req) body += ch;
      let parsed; try { parsed = JSON.parse(body || '{}'); } catch { res.writeHead(400).end('{"error":"bad json"}'); return; }
      return await handleMessages(parsed, res);
    }
    res.writeHead(404).end('{"error":"not found"}');
  } catch (e) { log('CRASH', e.stack || e); try { res.writeHead(500).end(JSON.stringify({ error: String(e.message || e) })); } catch {} }
}).listen(PORT, '127.0.0.1', () => log(`pally provider on http://127.0.0.1:${PORT} (authed: ${!!(tokens && tokens.access_token)})`));
