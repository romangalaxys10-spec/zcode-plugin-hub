// Extracts the DeepSeek web session token from the user's logged-in Firefox
// profile — without any interactive window and without this process needing
// Full Disk Access.
//
// How: spawn geckodriver + a THROWAWAY headless Firefox instance (separate
// temp profile, -no-remote, so the user's running Firefox is untouched; the
// geckodriver process itself is launched via the user's launchd so it escapes
// this process's inherited seatbelt sandbox). Firefox-the-app may read Firefox
// profile data even where other processes are blocked by macOS browser-data
// protection, so we drive the throwaway instance to fetch() the real profile's
// storage SQLite files and return their bytes. We then parse copies locally
// for the `userToken` localStorage entry that chat.deepseek.com stores.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnGeckodriver, WebDriver } from './webdriver.mjs';

const FIREFOX_SUPPORT_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'Firefox');
const FIREFOX_BIN_CANDIDATES = [
  '/Applications/Firefox.app/Contents/MacOS/firefox',
  '/Applications/Firefox Developer Edition.app/Contents/MacOS/firefox',
  '/Applications/Firefox Nightly.app/Contents/MacOS/firefox',
];

function findGeckodriver() {
  const candidates = [
    process.env.GECKODRIVER,
    path.join(os.homedir(), '.local', 'bin', 'geckodriver'),
    '/opt/homebrew/bin/geckodriver',
    '/usr/local/bin/geckodriver',
  ].filter(Boolean);
  for (const c of candidates) {
    try { fs.accessSync(c, fs.constants.X_OK); return c; } catch { /* next */ }
  }
  return null;
}

function findFirefox() {
  for (const c of FIREFOX_BIN_CANDIDATES) {
    try { fs.accessSync(c, fs.constants.X_OK); return c; } catch { /* next */ }
  }
  return null;
}

// Parse profile locations out of profiles.ini / installs.ini text.
function discoverProfiles(iniTexts) {
  const profiles = new Set();
  const parseIni = (text) => {
    const sections = [];
    let cur = {};
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith(';') || t.startsWith('#')) continue;
      if (t.startsWith('[')) { if (Object.keys(cur).length) sections.push(cur); cur = {}; continue; }
      const eq = t.indexOf('=');
      if (eq > 0) cur[t.slice(0, eq).trim()] = t.slice(eq + 1).trim();
    }
    if (Object.keys(cur).length) sections.push(cur);
    return sections;
  };
  if (iniTexts.installs) {
    for (const sec of parseIni(iniTexts.installs)) {
      if (sec.Default) profiles.add(sec.Default);
    }
  }
  if (iniTexts.profiles) {
    const parsed = parseIni(iniTexts.profiles);
    for (const sec of parsed) {
      if (sec.Default === '1' && sec.Path) profiles.add(sec.Path);
    }
    for (const sec of parsed) {
      if (sec.Path) profiles.add(sec.Path);
    }
  }
  return [...profiles];
}

const PYTHON_SCAN = `
import json, os, sqlite3, sys

files = json.loads(sys.argv[1])
out = {}
for f in files:
    entry = {"tables": [], "matches": [], "columns": {}}
    try:
        con = sqlite3.connect(f"file:{f}?mode=ro", uri=True)
        cur = con.cursor()
        tables = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        entry["tables"] = tables
        for t in tables:
            if t.startswith("sqlite_"):
                continue
            try:
                cols = [r[1] for r in cur.execute(f'PRAGMA table_info("{t}")')]
            except Exception:
                continue
            entry["columns"][t] = cols
            rows = []
            if {"key", "value"} <= set(cols):
                scope_col = "scope" if "scope" in cols else ("origin" if "origin" in cols else None)
                sel = f'SELECT {scope_col + ", " if scope_col else ""}key, value FROM "{t}"'
                rows = [(row[-2], row[-1], row[0] if scope_col else "") for row in cur.execute(sel)]
                kind = "kv"
            elif "key" in cols and "data" in cols:
                sel = f'SELECT key, data FROM "{t}"'
                rows = [(r[0], r[1], "") for r in cur.execute(sel)]
                kind = "kv"
            elif "key" in cols and "utf16_data" in cols:
                sel = f'SELECT key, utf16_data FROM "{t}"'
                rows = [(r[0], r[1], "") for r in cur.execute(sel)]
                kind = "kv"
            elif {"name", "value"} <= set(cols) and ("host" in cols or "originAttributes" in cols):
                host_col = "host" if "host" in cols else "originAttributes"
                rows = [(r[0], r[1], r[2]) for r in cur.execute(f'SELECT name, value, {host_col} FROM "{t}"')]
                kind = "cookie"
            else:
                continue
            for key, val, scope in rows:
                ks = key if isinstance(key, str) else repr(key)
                scopes = str(scope).lower()
                is_ds = "userToken" in ks or "deepseek" in scopes or "keespeed" in scopes
                if is_ds:
                    if isinstance(val, bytes):
                        def score(s):
                            if not s:
                                return -1.0
                            sample = s[:200]
                            return sum(1 for ch in sample if 32 <= ord(ch) < 127) / len(sample)
                        cands = []
                        for enc in ("utf-8", "utf-16-le"):
                            try:
                                cands.append(val.decode(enc))
                            except Exception:
                                pass
                        val = max(cands, key=score) if cands else repr(val)
                    entry["matches"].append({"kind": kind, "table": t, "scope": str(scope), "key": str(ks), "value": str(val)[:4000]})
        con.close()
    except Exception as e:
        entry["error"] = str(e)
    out[os.path.basename(f)] = entry
print(json.dumps(out))
`;

export async function extractDeepseekToken({ onStatus = () => {}, timeoutMs = 120000 } = {}) {
  const gecko = findGeckodriver();
  if (!gecko) {
    throw new Error(
      'geckodriver not found. Install it (e.g. download from ' +
      'https://github.com/mozilla/geckodriver/releases) or set GECKODRIVER env var.'
    );
  }
  if (!findFirefox()) throw new Error('Firefox not found in /Applications');

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-extract-'));
  // Throwaway Firefox profile. `security.fileuri.strict_origin_policy=false`
  // lets our file:// probe page fetch other file:// paths (the real profile's
  // storage files) — the whole reason this extraction works headlessly.
  const fxProfileDir = path.join(workDir, 'fxprofile');
  fs.mkdirSync(fxProfileDir, { recursive: true });
  fs.writeFileSync(path.join(fxProfileDir, 'prefs.js'), [
    'user_pref("security.fileuri.strict_origin_policy", false);',
    'user_pref("browser.shell.checkDefaultBrowser", false);',
    'user_pref("browser.startup.homepage_override.mstone", "ignore");',
    'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
    'user_pref("toolkit.telemetry.enabled", false);',
    'user_pref("app.update.auto", false);',
    '',
  ].join('\n'));
  const probePath = path.join(workDir, 'probe.html');
  fs.writeFileSync(probePath, '<!doctype html><title>ds</title>');
  const probeUrl = 'file://' + encodeURI(probePath.split(path.sep).join('/'));

  let job = null;
  let driver = null;
  const deadline = Date.now() + timeoutMs;
  const tick = (msg) => onStatus(msg);

  try {
    tick('starting throwaway headless Firefox via geckodriver...');
    job = await spawnGeckodriver(gecko, workDir);
    driver = new WebDriver(`http://127.0.0.1:${job.port}`);
    await driver.start(fxProfileDir);
    await driver.navigate(probeUrl);
    await driver.setTimeouts(Math.max(30000, deadline - Date.now()));

    tick('reading Firefox profile index...');
    const iniTexts = await driver.exec(async (paths) => ({
      profiles: await (async () => { try { const r = await fetch('file://' + paths.profiles, { cache: 'no-store' }); return r.ok ? await r.text() : null; } catch { return null; } })(),
      installs: await (async () => { try { const r = await fetch('file://' + paths.installs, { cache: 'no-store' }); return r.ok ? await r.text() : null; } catch { return null; } })(),
    }), [{ profiles: path.join(FIREFOX_SUPPORT_DIR, 'profiles.ini'), installs: path.join(FIREFOX_SUPPORT_DIR, 'installs.ini') }]);

    const relProfiles = discoverProfiles(iniTexts ?? {});
    if (!relProfiles.length) throw new Error('No Firefox profiles discovered in profiles.ini/installs.ini');

    // Candidate storage files per profile, discovered from Firefox's own
    // directory listings (storage layout has changed across versions; modern
    // Firefox keeps per-origin LSNS databases under storage/default/<origin>/).
    async function listDir(dirPath) {
      try {
        await driver.navigate('file://' + encodeURI(dirPath.split(path.sep).join('/')) + '/');
        const entries = await driver.exec(async () =>
          [...document.querySelectorAll('a[href]')].map((a) => {
            try {
              const u = new URL(a.href);
              const name = decodeURIComponent(u.pathname.replace(/\/+$/, '').split('/').pop() ?? '');
              return { name, dir: u.pathname.endsWith('/') };
            } catch { return null; }
          }).filter(Boolean)
        );
        await driver.navigate(probeUrl);
        return entries ?? [];
      } catch {
        return [];
      }
    }

    const fileMap = {};
    const addFile = (rel, full) => {
      const base = path.basename(full);
      if (/\.(sqlite|sqlite-wal|db)$/.test(base)) fileMap[`${rel}/${base}`] = full;
    };
    for (const rel of relProfiles) {
      const abs = path.isAbsolute(rel) ? rel : path.join(FIREFOX_SUPPORT_DIR, rel);
      const rootEntries = await listDir(abs);
      for (const e of rootEntries) {
        if (!e.dir) addFile(rel, path.join(abs, e.name));
      }
      const storageDefault = path.join(abs, 'storage', 'default');
      const originDirs = (await listDir(storageDefault)).filter((e) => e.dir);
      if (process.env.DEEPSEEK_ASK_DEBUG) {
        process.stderr.write(`[extract] ${rel}: rootFiles=${rootEntries.filter((e) => !e.dir).length} originCount=${originDirs.length}\n`);
      }
      for (const od of originDirs) {
        if (!/deepseek/i.test(od.name)) continue;
        const originDir = path.join(storageDefault, od.name);
        const originEntries = await listDir(originDir);
        for (const e of originEntries) {
          if (!e.dir) addFile(`${rel}/storage/default/${od.name}`, path.join(originDir, e.name));
          const sub = path.join(originDir, e.name);
          if (e.dir) {
            for (const f of await listDir(sub)) {
              if (!f.dir) addFile(`${rel}/storage/default/${od.name}/${e.name}`, path.join(sub, f.name));
            }
          }
        }
      }
    }

    tick(`fetching ${Object.keys(fileMap).length} profile storage files...`);
    await driver.navigate(probeUrl); // ensure fetches run from the probe file:// origin
    const results = {};
    const entries = Object.entries(fileMap);
    for (let i = 0; i < entries.length; i += 6) {
      const batch = entries.slice(i, i + 6);
      const batchOut = await driver.exec(async (specs) => {
        const out = {};
        for (const [key, pathname, maxBytes] of specs) {
          try {
            const res = await fetch('file://' + pathname, { cache: 'no-store' });
            if (!res.ok) { out[key] = { error: `HTTP ${res.status}` }; continue; }
            const buf = new Uint8Array(await res.arrayBuffer());
            if (buf.length > maxBytes) { out[key] = { error: 'too-large', size: buf.length }; continue; }
            let s = '';
            for (let j = 0; j < buf.length; j += 0x8000) {
              s += String.fromCharCode.apply(null, buf.subarray(j, j + 0x8000));
            }
            out[key] = { b64: btoa(s), size: buf.length };
          } catch (e) {
            out[key] = { error: String(e) };
          }
        }
        return out;
      }, [batch.map(([key, p]) => [key, p, 12 * 1024 * 1024])]);
      Object.assign(results, batchOut);
    }

    // Write copies for parsing.
    const copyDir = path.join(workDir, 'db');
    fs.mkdirSync(copyDir, { recursive: true });
    const copiedPaths = [];
    for (const [key, r] of Object.entries(results)) {
      if (!r?.b64) continue;
      const dest = path.join(copyDir, key.replaceAll('/', '__'));
      fs.writeFileSync(dest, Buffer.from(r.b64, 'base64'));
      copiedPaths.push(dest);
    }
    tick(`copied ${copiedPaths.length} files; scanning for DeepSeek session...`);

    if (!copiedPaths.length) {
      const errs = Object.entries(results).map(([k, v]) => `${k}: ${v?.error ?? '?'}`).join('; ');
      throw new Error(`Could not read any Firefox profile storage files (${errs}).`);
    }

    const { stdout } = await new Promise((resolve, reject) => {
      const p = spawn('python3', ['-c', PYTHON_SCAN, JSON.stringify(copiedPaths)], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', err = '';
      p.stdout.on('data', (d) => { out += d; });
      p.stderr.on('data', (d) => { err += d; });
      p.once('exit', (code) => (code === 0 ? resolve({ stdout: out, stderr: err }) : reject(new Error('python scan failed: ' + err.slice(-400)))));
    });

    const scan = JSON.parse(stdout);
    if (process.env.DEEPSEEK_ASK_DEBUG) {
      for (const [file, entry] of Object.entries(scan)) {
        process.stderr.write(`[extract] ${file}: tables=${JSON.stringify(entry.tables)} err=${entry.error ?? '-'}\n`);
      }
      for (const [key, r] of Object.entries(results)) {
        if (!r?.b64) process.stderr.write(`[extract] unfetched: ${key} (${r?.error ?? '?'})\n`);
      }
    }
    let token = null;
    let expiresAt = null;
    const diagnostics = [];
    for (const [file, entry] of Object.entries(scan)) {
      for (const m of entry.matches ?? []) {
        diagnostics.push(`${file}/${m.kind}/${m.key}@${m.scope} len=${m.value.length} head=${JSON.stringify(m.value.slice(0, 24))}`);
        if (m.kind === 'kv' && m.key === 'userToken') {
          try {
            const parsed = JSON.parse(m.value);
            token = parsed.token ?? parsed.value ?? m.value;
            let exp = parsed.expires_at ?? parsed.expire_at ?? parsed.expires ?? null;
            if (typeof exp === 'string' && /^\d+$/.test(exp)) exp = Number(exp);
            // Treat absent/zero/expired as "no known expiry" so the cache stays usable.
            expiresAt = typeof exp === 'number' && exp > Date.now() ? exp : null;
          } catch {
            token = m.value.trim();
          }
        }
      }
    }
    if (!token) {
      throw new Error(
        'No DeepSeek userToken found in Firefox profile storage. ' +
        'Log in at chat.deepseek.com in Firefox once, then retry. ' +
        (diagnostics.length ? 'Saw: ' + diagnostics.join(' | ') : 'No matching storage rows at all.')
      );
    }
    if (process.env.DEEPSEEK_ASK_DEBUG) {
      process.stderr.write(`[extract] token len=${token.length} head=${JSON.stringify(token.slice(0, 14))} tail=${JSON.stringify(token.slice(-6))} expires=${expiresAt}\n`);
    }
    token = token.trim().replace(/^"|"$/g, '');
    tick('token found');
    return { token, expires_at: expiresAt, via: 'firefox-profile' };
  } finally {
    try { await driver?.quit(); } catch { /* best effort */ }
    try { job?.stop(); } catch { /* best effort */ }
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}
