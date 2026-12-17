#!/usr/bin/env node
/* One-time OAuth helper for the Pally MCP provider: registers nothing (client
 * already registered), opens the authorize page, catches the redirect on
 * 127.0.0.1:8499, exchanges the code (PKCE) and saves tokens to
 * ~/.config/pally-mcp/tokens.json. */
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const AUTH = 'https://agent.pally.com/mcp/oauth/authorize';
const TOKEN = 'https://agent.pally.com/mcp/oauth/token';
const CLIENT_ID = 'mYCVA7LTt6FkrhBVySGO2uNOmzIJ361I0dwBTFUx5hU';
const REDIRECT = 'http://127.0.0.1:8499/callback';
const OUT = join(homedir(), '.config', 'pally-mcp', 'tokens.json');

const verifier = randomBytes(48).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = randomBytes(12).toString('base64url');

const url = `${AUTH}?response_type=code&client_id=${encodeURIComponent(CLIENT_ID)}&redirect_uri=${encodeURIComponent(REDIRECT)}&scope=mcp&state=${state}&code_challenge=${challenge}&code_challenge_method=S256`;

const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1:8499');
  if (u.pathname !== '/callback') { res.writeHead(404).end(); return; }
  if (u.searchParams.get('state') !== state) { res.writeHead(400).end('state mismatch'); return; }
  const code = u.searchParams.get('code');
  if (!code) { res.writeHead(400).end('no code'); return; }
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end('<h2>Pally authorized. You can close this tab and go back to ZCode.</h2>');
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: CLIENT_ID, code_verifier: verifier });
  try {
    const tr = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    if (!tr.ok) { console.error('token endpoint HTTP', tr.status, (await tr.text()).slice(0, 300)); process.exit(1); }
    const tj = await tr.json();
    if (!tj.access_token) { console.error('token exchange failed:', JSON.stringify(tj)); process.exit(1); }
    mkdirSync(join(homedir(), '.config', 'pally-mcp'), { recursive: true });
    writeFileSync(OUT, JSON.stringify({ ...tj, obtainedAt: Date.now() }, null, 2), { mode: 0o600 });
  console.log('[pally-auth] tokens saved to', OUT);
    console.log('[pally-auth] access token starts:', String(tj.access_token).slice(0, 12) + '...');
    server.close();
    process.exit(0);
  } catch (e) { console.error('exchange crashed:', e && e.message || e); process.exit(1); }
});
server.listen(8499, '127.0.0.1', () => {
  console.log('[pally-auth] waiting for authorization on', REDIRECT);
  try { spawn('open', ['-a', 'Firefox', url]); } catch (e) { console.error('[pally-auth] could not open a browser; visit the URL above manually'); }
  console.log('[pally-auth] opened:', url.slice(0, 80) + '...');
});
