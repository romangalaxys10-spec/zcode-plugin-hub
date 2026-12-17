// Shared WebDriver plumbing: geckodriver spawned OUTSIDE this process's
// inherited seatbelt sandbox via the user's launchd (Firefox cannot start as
// a child of a sandboxed process), plus a minimal W3C WebDriver client.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';

export function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

export function waitForPort(port, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    (function attempt() {
      if (Date.now() - started > timeoutMs) { reject(new Error('geckodriver did not open a port in time')); return; }
      const sock = net.connect({ port, host: '127.0.0.1' });
      const timer = setTimeout(() => { sock.destroy(); attempt(); }, 2000);
      sock.once('connect', () => { clearTimeout(timer); sock.destroy(); resolve(); });
      sock.once('error', () => {
        clearTimeout(timer);
        setTimeout(attempt, 150);
      });
    })();
  });
}

// Spawns geckodriver via launchd. Returns { port, stop } — call stop() when done.
export async function spawnGeckodriver(geckoPath, workDir) {
  const port = await freePort();
  const label = `ds-gecko-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const outLog = `${workDir}/gecko.out`;
  const errLog = `${workDir}/gecko.err`;
  await new Promise((resolve, reject) => {
    execFile('launchctl', ['submit', '-l', label, '-o', outLog, '-e', errLog, '--', geckoPath,
      '--port', String(port), '--log', 'debug'], (err) => (err ? reject(err) : resolve()));
  });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    try { execFile('launchctl', ['remove', label], () => {}); } catch { /* gone */ }
  };
  let stopChecked = false;
  let check = null;
  const failed = new Promise((_, reject) => {
    check = setInterval(() => {
      for (const log of [outLog, errLog]) {
        try {
          if (/geckodriver exited|panicked/.test(fs.readFileSync(log, 'utf8').slice(-2000))) {
            if (check) clearInterval(check);
            reject(new Error(`geckodriver failed to start (see ${log})`));
            return;
          }
        } catch { /* not written yet */ }
      }
    }, 300);
    setTimeout(() => { if (check) clearInterval(check); }, 20000);
  });
  await Promise.race([waitForPort(port), failed]);
  if (check) clearInterval(check);
  return { port, stop };
}

export class WebDriver {
  constructor(base) { this.base = base; this.sessionId = null; }

  async request(method, urlPath, body) {
    const res = await fetch(this.base + urlPath, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(180000),
    });
    const raw = await res.text().catch(() => '');
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch { /* keep raw */ }
    if (!res.ok || data.error) {
      const detail = data.message ?? data.value?.message ?? raw.slice(0, 400) ?? '(no body)';
      throw new Error(`WebDriver ${method} ${urlPath} failed: ${data.error ?? data.value?.error ?? res.status} — ${detail}`);
    }
    return data.value ?? data;
  }

  async start(profileDir) {
    const args = ['-headless', '-no-remote'];
    if (profileDir) args.push('-profile', profileDir);
    const value = await this.request('POST', '/session', {
      capabilities: {
        alwaysMatch: {
          browserName: 'firefox',
          'moz:firefoxOptions': {
            args,
            prefs: {
              'browser.shell.checkDefaultBrowser': false,
              'browser.startup.homepage_override.mstone': 'ignore',
              'datareporting.policy.dataSubmissionEnabled': false,
              'toolkit.telemetry.enabled': false,
              'app.update.auto': false,
            },
          },
        },
      },
    });
    this.sessionId = value.sessionId;
    return value;
  }

  async navigate(url) { await this.request('POST', `/session/${this.sessionId}/url`, { url }); }

  // Runs an async function in the page. `args` must be a SINGLE-element array;
  // the function receives that one JSON value as its argument.
  async exec(scriptFn, args = [null]) {
    const script = `return (${scriptFn.toString()})(arguments[0])`;
    return this.request('POST', `/session/${this.sessionId}/execute/sync`, { script, args });
  }

  async setTimeouts(scriptMs = 120000) {
    await this.request('POST', `/session/${this.sessionId}/timeouts`, { script: scriptMs, pageLoad: 60000, implicit: 0 });
  }

  async setWindowRect({ width, height }) {
    await this.request('POST', `/session/${this.sessionId}/window/rect`, { width, height });
  }

  async screenshot() {
    const data = await this.request('GET', `/session/${this.sessionId}/screenshot`);
    return Buffer.from(data, 'base64');
  }

  async quit() {
    try { await this.request('DELETE', `/session/${this.sessionId}`); } catch { /* already gone */ }
  }
}
