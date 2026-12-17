// DeepSeek web (chat.deepseek.com) client: token validation, PoW challenge,
// and streaming chat completion. Uses the same endpoints as the logged-in
// web app, authenticated with the user's own Bearer token.
import { solvePow } from './pow.mjs';

export const BASE = 'https://chat.deepseek.com';

const DS_HEADERS = {
  'content-type': 'application/json',
  'origin': BASE,
  'referer': BASE + '/',
  'x-client-version': '2.4.2',
  'x-client-platform': 'web',
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
};

function authHeaders(token) {
  return { ...DS_HEADERS, authorization: `Bearer ${token}` };
}

class ApiError extends Error {
  constructor(msg, { code, status } = {}) {
    super(msg);
    this.code = code;
    this.status = status;
  }
}

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(`Non-JSON response (HTTP ${res.status}): ${text.slice(0, 200)}`, { status: res.status });
  }
}

// DeepSeek wraps responses inconsistently ({code,data} and/or
// {biz_code,biz_data}, sometimes nested). Peel every layer that carries a
// status code; throw on the first non-zero one.
function unwrap(body, depth = 0) {
  while (body && typeof body === 'object' && depth < 5) {
    const code = body.code ?? body.biz_code;
    if (code === undefined) break;
    if (code !== 0) {
      throw new ApiError(body.msg || body.biz_msg || `DeepSeek error ${code}`, { code });
    }
    const next = body.data ?? body.biz_data;
    if (next === undefined || next === null) return next;
    body = next;
    depth++;
  }
  return body;
}

export async function validateToken(token, { timeoutMs = 15000 } = {}) {
  const res = await fetch(`${BASE}/api/v0/users/current`, {
    method: 'GET',
    headers: authHeaders(token),
    signal: AbortSignal.timeout(timeoutMs),
  });
  let body;
  try {
    body = unwrap(await readJson(res));
  } catch (e) {
    return { ok: false, error: e.message, code: e.code };
  }
  if (body && typeof body === 'object') {
    return { ok: true, user: body };
  }
  return { ok: false, error: `HTTP ${res.status}` };
}

export async function createPowChallenge(token, targetPath = '/api/v0/chat/completion') {
  const res = await fetch(`${BASE}/api/v0/chat/create_pow_challenge`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({ target_path: targetPath }),
    signal: AbortSignal.timeout(20000),
  });
  let body = unwrap(await readJson(res));
  const challenge = body?.challenge ?? body;
  if (process.env.DEEPSEEK_ASK_DEBUG) {
    console.error('[pow] challenge:', JSON.stringify(challenge)?.slice(0, 400));
  }
  return challenge;
}

// Create a chat session; 2026+ API requires its id in completion requests.
export async function createChatSession(token) {
  const res = await fetch(`${BASE}/api/v0/chat_session/create`, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({}),
    signal: AbortSignal.timeout(20000),
  });
  const body = unwrap(await readJson(res));
  const id = body?.chat_session?.id ?? body?.id ?? body?.chat_session_id ?? null;
  if (!id) throw new ApiError(`chat_session/create returned no id: ${JSON.stringify(body)?.slice(0, 200)}`);
  return id;
}

// Upload an image/file for use in a completion (POW is scoped to the upload path).
export async function uploadFile(token, filePath, { onStatus = () => {} } = {}) {
  const { createPowChallenge } = await import('./api.mjs').then(m => m);
  const { solvePow } = await import('./pow.mjs');
  const challenge = await createPowChallenge(token, '/api/v0/file/upload_file');
  const pow = await solvePow(challenge);
  const buf = await import('node:fs/promises').then(m => m.readFile(filePath));
  const ext = filePath.match(/\.(png|jpe?g|webp|gif)$/i)?.[1]?.toLowerCase() ?? 'png';
  const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
  const form = new FormData();
  const baseName = filePath.split(/[/\\]/).pop();
  form.append('file', new Blob([buf], { type: mime }), baseName);
  const { 'content-type': _drop, ...authNoCT } = authHeaders(token);
  const res = await fetch(`${BASE}/api/v0/file/upload_file`, {
    method: 'POST',
    headers: { ...authNoCT, 'x-ds-pow-response': pow },
    body: form,
    signal: AbortSignal.timeout(120000),
  });
  const body = unwrap(await readJson(res));
  const file = body?.file ?? body;
  const id = file?.id;
  if (!id) throw new ApiError(`upload_file returned no id: ${JSON.stringify(body)?.slice(0, 200)}`);
  onStatus(`uploaded ${id}, waiting for processing...`);
  // Poll until SUCCESS (images become previewable after server-side processing)
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 3000));
    const check = await fetch(`${BASE}/api/v0/file/fetch_files?file_ids=${encodeURIComponent(id)}`, {
      headers: authHeaders(token),
      signal: AbortSignal.timeout(20000),
    });
    const info = unwrap(await readJson(check));
    const f = info?.files?.[0];
    if (f?.status === 'SUCCESS') { onStatus(`file processed (${f.token_usage ?? '?'} tokens)`); return id; }
    if (f?.status === 'FAILED') throw new ApiError(`file processing failed: ${f.error_code}`);
  }
  onStatus('file still processing after 2 minutes; continuing anyway');
  return id;
}

// Yields raw SSE chunk objects from /api/v0/chat/completion.
export async function* completionStream(token, message, {
  think = false,
  search = false,
  timeoutMs = 300000,
  parentMessageId = null,
  chatSessionId = null,
  refFileIds = [],
  refFileExtensions = null,
} = {}) {
  const body = {
    prompt: message,
    ref_file_ids: refFileIds,
    search_status: search ? 1 : 0,
    thinking_enabled: think,
  };
  if (refFileIds.length) {
    body.file_extensions = refFileExtensions ?? refFileIds.map(() => '.png');
  }
  if (chatSessionId) body.chat_session_id = chatSessionId;
  if (parentMessageId) body.parent_message_id = parentMessageId;

  const info = await createPowChallenge(token);
  const solution = await solvePow(info);
  if (!body.chat_session_id) {
    body.chat_session_id = await createChatSession(token);
  }
  const res = await fetch(`${BASE}/api/v0/chat/completion`, {
    method: 'POST',
    headers: { ...authHeaders(token), 'x-ds-pow-response': solution },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ApiError(`completion HTTP ${res.status}: ${text.slice(0, 300)}`, { status: res.status });
  }
  if (!res.body) throw new ApiError('completion returned no body stream');

  // Error/edge responses arrive as plain JSON, not SSE.
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('event-stream')) {
    const text = await res.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ApiError(`completion: unexpected non-stream body: ${text.slice(0, 300)}`, { status: res.status });
    }
    const unwrapped = unwrap(parsed); // throws on error codes like INVALID_POW_RESPONSE
    yield unwrapped;
    return;
  }

  // SSE: 2026 protocol streams JSON-patch ops against a response tree
  // (fragments[].content). After the first explicit op, bare {"v":"..."}
  // data lines continue appending to the same path. Snapshots can repeat
  // with cumulative content, so deltas are deduped per fragment via
  // emitted-length tracking.
  const state = { response: null };
  const emitted = []; // emitted char count per fragment index
  const ctx = { state, emitted, lastPath: null };
  let eventName = null;
  const decoder = new TextDecoder();
  const reader = res.body.getReader();
  let buffer = '';
  const handleData = function* (payload) {
    let msg;
    try { msg = JSON.parse(payload); } catch { return; }
    if (typeof msg !== 'object' || msg === null) return;
    if (eventName === 'ready') {
      yield { kind: 'meta', model: msg.model_type ?? null, responseMessageId: msg.response_message_id ?? null, requestMessageId: msg.request_message_id ?? null };
      return;
    }
    if (eventName === 'title') {
      yield { kind: 'title', text: typeof msg?.content === 'string' ? msg.content : '' };
      return;
    }
    if (eventName === 'close') return;
    if (typeof msg !== 'object' || msg === null) return;
    if (typeof msg.v === 'string' && msg.o === undefined && msg.p === undefined && ctx.lastPath) {
      // Continuation delta for the last explicit path. Bare values arriving
      // while the last path is the fragments array belong to the newest
      // fragment's content.
      let p = ctx.lastPath;
      if (p.endsWith('/fragments')) p += '/-1/content';
      yield* applyOp(ctx, '', { p, o: 'APPEND', v: msg.v });
      return;
    }
    if (msg.o === undefined && msg.p === undefined) {
      // Full-state snapshot: {v:{response:{fragments:[...]}}}. May repeat.
      if (msg.v?.response) state.response = msg.v.response;
      else if (msg.v && !state.response) state.response = msg.v;
      yield* emitFragmentDeltas(ctx);
      return;
    }
    yield* applyOp(ctx, '', msg);
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line.startsWith('event:')) { eventName = line.slice(6).trim(); continue; }
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        yield* handleData(payload);
      }
    }
  } finally {
    reader.releaseLock?.();
  }
}

// --- 2026 JSON-patch stream helpers ---------------------------------------

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stepInto(node, seg) {
  if (UNSAFE_KEYS.has(seg)) return undefined;
  if (Array.isArray(node)) {
    const idx = seg === '-1' ? node.length - 1 : Number(seg);
    return Number.isInteger(idx) ? node[idx] : undefined;
  }
  if (node && typeof node === 'object') return node[seg];
  return undefined;
}

function assignAt(node, seg, value) {
  if (UNSAFE_KEYS.has(seg)) return;
  if (Array.isArray(node)) {
    if (seg === '-1') node.push(value);
    else node[Number(seg)] = value;
  } else if (node && typeof node === 'object') {
    node[seg] = value;
  }
}

function fragmentKind(frag) {
  return frag?.type === 'THINK' || frag?.type === 'THINKING' ? 'thinking' : 'content';
}

// Emit only the portion of each fragment's content not yet emitted —
// snapshots and appends may overlap or repeat.
function* emitFragmentDeltas(ctx) {
  const frags = ctx.state.response?.fragments;
  if (!Array.isArray(frags)) return;
  for (let i = 0; i < frags.length; i++) {
    const frag = frags[i];
    const content = typeof frag?.content === 'string' ? frag.content : '';
    const already = ctx.emitted[i] ?? 0;
    if (content.length > already) {
      ctx.emitted[i] = content.length;
      if (content.length > already) yield { kind: fragmentKind(frag), text: content.slice(already) };
    } else if (content.length < already) {
      ctx.emitted[i] = content.length; // content was truncated/replaced
    }
  }
}

function* applyOp(ctx, basePath, op) {
  const fullPath = [basePath, op.p ?? ''].filter(Boolean).join('/');
  if (op.o === 'BATCH') {
    for (const sub of Array.isArray(op.v) ? op.v : []) {
      yield* applyOp(ctx, fullPath, sub);
    }
    return;
  }
  // String values with no explicit op are appends (seen in the wild).
  const kind = op.o ?? (typeof op.v === 'string' ? 'APPEND' : 'SET');
  const segs = fullPath.split('/').filter(Boolean);
  let node = ctx.state;
  for (let i = 0; i < segs.length - 1; i++) {
    node = stepInto(node, segs[i]);
    if (node === undefined || node === null) return;
  }
  const key = segs[segs.length - 1];
  if (key === undefined) return;

  ctx.lastPath = fullPath;
  if (kind === 'APPEND') {
    const cur = node[key];
    if (Array.isArray(cur)) {
      // APPEND on an array (e.g. fragments) pushes new entries.
      for (const entry of Array.isArray(op.v) ? op.v : [op.v]) cur.push(entry);
    } else {
      node[key] = (typeof cur === 'string' ? cur : '') + String(op.v ?? '');
    }
  } else if (kind === 'SET') {
    assignAt(node, key, op.v);
    if (key === 'status' && typeof op.v === 'string') {
      yield { kind: 'status', value: op.v };
    }
  } else if (op.o === 'INSERT' && Array.isArray(node)) {
    const idx = key === '-1' ? node.length : Number(key);
    node.splice(Number.isInteger(idx) ? idx : node.length, 0, op.v);
  } else {
    assignAt(node, key, op.v);
  }
  if (segs[segs.length - 1] === 'content' && segs[segs.length - 3] !== 'fragments' && typeof op.v === 'string' && op.v) {
    // Non-fragment content path (defensive): emit the delta directly.
    yield { kind: 'content', text: op.v };
  }
  yield* emitFragmentDeltas(ctx);
}

// Convenience: full ask -> {content, reasoning, finishReason, meta}
export async function ask(token, question, opts = {}) {
  const { onContent, onReasoning, ...streamOpts } = opts;
  let content = '';
  let reasoning = '';
  let status = null;
  // Create the session here (when not continuing) so the caller can learn its id.
  let chatSessionId = streamOpts.chatSessionId ?? null;
  if (!chatSessionId) chatSessionId = await createChatSession(token);
  const meta = {
    chatSessionId,
    responseMessageId: null,
    model: null,
    title: null,
  };

  for await (const chunk of completionStream(token, question, { ...streamOpts, chatSessionId })) {
    switch (chunk?.kind) {
      case 'content':
        content += chunk.text;
        onContent?.(chunk.text);
        break;
      case 'thinking':
        reasoning += chunk.text;
        onReasoning?.(chunk.text);
        break;
      case 'status':
        status = chunk.value;
        break;
      case 'meta':
        if (chunk.model) meta.model = chunk.model;
        if (chunk.responseMessageId) meta.responseMessageId = chunk.responseMessageId;
        break;
      case 'title':
        meta.title = chunk.text;
        break;
      default:
        break;
    }
  }

  const finishReason = status ? (status === 'FINISHED' ? 'stop' : status.toLowerCase()) : null;
  return { content: content.trim(), reasoning: reasoning.trim(), finishReason, meta };
}
