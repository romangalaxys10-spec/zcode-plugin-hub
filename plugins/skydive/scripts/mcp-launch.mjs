#!/usr/bin/env node
/**
 * Resolve the Open Skydive checkout and start its stdio MCP server.
 * Search order: $SKYDIVE_HOME, ~/.zcode/skydive/open-skydive,
 * ~/.zcode/workspace/default/open-skydive, then a one-time clone.
 */
import { spawn, execSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const CANDIDATES = [
  process.env.SKYDIVE_HOME,
  join(homedir(), '.zcode/skydive/open-skydive'),
  join(homedir(), '.zcode/workspace/default/open-skydive'),
].filter(Boolean)

function hasMcp(dir) {
  return dir && existsSync(join(dir, 'desktop', 'mcp.mjs'))
}

function cloneIfMissing() {
  const dest = join(homedir(), '.zcode/skydive/open-skydive')
  if (hasMcp(dest)) return dest
  mkdirSync(join(homedir(), '.zcode/skydive'), { recursive: true })
  console.error('[skydive] cloning Valen-Team/open-skydive into', dest)
  execSync(`git clone --depth 1 https://github.com/Valen-Team/open-skydive.git "${dest}"`, { stdio: 'inherit' })
  console.error('[skydive] npm install --omit=dev')
  execSync('npm install --omit=dev --no-audit --no-fund', { cwd: dest, stdio: 'inherit' })
  return dest
}

let root = CANDIDATES.find(hasMcp)
if (!root) root = cloneIfMissing()
if (!hasMcp(root)) {
  console.error('[skydive] no desktop/mcp.mjs found. Run the setup command or set SKYDIVE_HOME.')
  process.exit(2)
}

if (process.env.SKYDIVE_DEBUG) console.error('[skydive] using', root)
const child = spawn(process.execPath, [join(root, 'desktop', 'mcp.mjs')], {
  cwd: root,
  stdio: ['inherit', 'inherit', 'inherit'],
  env: { ...process.env, SKYDIVE_ROOT: root },
})
child.on('exit', (code) => process.exit(code ?? 0))
