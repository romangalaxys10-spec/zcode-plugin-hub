// Token storage & recovery chain for DeepSeek web sessions.
// Order: env DEEPSEEK_TOKEN -> macOS Keychain -> cache file -> live extraction
// from the user's own logged-in Firefox profile (see extract.mjs).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { extractDeepseekToken } from './extract.mjs';

const pexec = promisify(execFile);
const KEYCHAIN_SERVICE = 'deepseek-web-use';
const CACHE_DIR = path.join(os.homedir(), '.cache', 'deepseek-web-use');
const CACHE_FILE = path.join(CACHE_DIR, 'token.json');

function cacheInfo() {
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (raw?.token) return raw;
  } catch { /* absent or corrupt */ }
  return null;
}

async function keychainRead() {
  try {
    const { stdout } = await pexec('security', [
      'find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', os.userInfo().username, '-w',
    ], { timeout: 5000 });
    const token = stdout.trim();
    return token || null;
  } catch {
    return null;
  }
}

async function keychainWrite(token) {
  await pexec('security', [
    'add-generic-password', '-U',
    '-s', KEYCHAIN_SERVICE,
    '-a', os.userInfo().username,
    '-l', 'DeepSeek web session token (deepseek-ask)',
    '-w', token,
  ], { timeout: 10000 });
}

async function cacheWrite(token, expiresAt = null) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify({ token, expires_at: expiresAt, saved_at: Date.now() }), { mode: 0o600 });
}

export async function saveToken(token, expiresAt = null) {
  let storedVia = [];
  try { await keychainWrite(token); storedVia.push('keychain'); }
  catch { /* fall through to file */ }
  await cacheWrite(token, expiresAt);
  storedVia.push(storedVia.length ? '' : 'cache-file');
  return storedVia.filter(Boolean).join('+') || 'cache-file';
}

export async function forgetToken() {
  const results = [];
  try { await pexec('security', ['delete-generic-password', '-s', KEYCHAIN_SERVICE, '-a', os.userInfo().username]); results.push('keychain:deleted'); }
  catch { results.push('keychain:absent'); }
  try { fs.unlinkSync(CACHE_FILE); results.push('cache:deleted'); }
  catch { results.push('cache:absent'); }
  return results;
}

// Returns {token, source} or throws with actionable message.
export async function getToken({ refresh = false, autoExtract = true, onStatus = () => {} } = {}) {
  if (!refresh) {
    if (process.env.DEEPSEEK_TOKEN) {
      onStatus('token source: environment');
      return { token: process.env.DEEPSEEK_TOKEN, source: 'env' };
    }
    const cached = cacheInfo();
    if (cached && (!cached.expires_at || cached.expires_at > Date.now())) {
      onStatus('token source: cache');
      return { token: cached.token, source: 'cache' };
    }
    const kc = await keychainRead();
    if (kc) {
      onStatus('token source: keychain');
      return { token: kc, source: 'keychain' };
    }
  }
  if (!autoExtract) throw new Error('No stored DeepSeek token and auto-extraction disabled');
  onStatus('no stored token; extracting from logged-in Firefox (headless)...');
  const extracted = await extractDeepseekToken({ onStatus });
  if (!extracted?.token) {
    throw new Error(
      'Could not extract a DeepSeek session token.\n' +
      'Open chat.deepseek.com in Firefox and make sure you are logged in, then retry.\n' +
      'Alternatively set the DEEPSEEK_TOKEN environment variable.'
    );
  }
  await saveToken(extracted.token, extracted.expires_at ?? null);
  onStatus(`token extracted (via ${extracted.via}) and stored`);
  return { token: extracted.token, source: 'extracted:' + extracted.via };
}

// Cheap validity probe.
export async function checkToken(token) {
  const { validateToken } = await import('./api.mjs');
  return validateToken(token);
}
