# ZCode Claude Optimizer

Cross-platform wrapper for [ZCode Desktop](https://zcode.dev) that injects environment variables for Claude Code integration and handles sandbox issues automatically.

**Supports:** Ubuntu/Linux, macOS, Windows

---

## Features

- **Auto-detection** — finds your ZCode installation automatically (system or user-space)
- **Smart sandbox handling** — only uses `--no-sandbox` when needed (prevents white screen on system installs)
- **Cross-platform** — bash wrapper for Linux/macOS, PowerShell wrapper for Windows
- **User config** — override any setting via `~/.zcode-wrapper.conf`
- **Idempotent install** — safe to re-run, won't overwrite existing config
- **Auto-updater protection** — prevents ZCode updates from overwriting the wrapper

---

## Quick Install

### Linux / macOS

```bash
git clone https://github.com/roman-ryzenadvanced/zcode-claude-optimizer.git
cd zcode-claude-optimizer
./install.sh
```

### Windows (PowerShell)

```powershell
git clone https://github.com/roman-ryzenadvanced/zcode-claude-optimizer.git
cd zcode-claude-optimizer
.\install.ps1
```

---

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `BASH_DEFAULT_TIMEOUT_MS` | `3000000` | Prevents premature bash tool kills (50 min) |
| `POWERSHELL_DEFAULT_TIMEOUT_MS` | `3000000` | Prevents premature PowerShell tool kills |
| `DISABLE_TELEMETRY` | `1` | Disables ZCode telemetry |
| `DISABLE_AUTOUPDATER` | `1` | Prevents auto-updates from overwriting wrapper |
| `AGENT_TEAMS` | `1` | Enables experimental multi-agent teams |
| `FORK_SUBAGENT` | `1` | Enables fork-based subagent spawning |
| `TOOL_STREAMING` | `1` | Enables tool output streaming |
| `CLAUDE_CODE_USE_POWERSHELL_TOOL` | `false` | Forces bash over PowerShell (Linux/macOS only) |
| `MAX_ASYNC_PARALLEL_TOOL_CALLS` | `20` | Max parallel tool calls |

---

## Sandbox Logic

The wrapper intelligently decides whether to pass `--no-sandbox`:

```
macOS?
  → NO --no-sandbox (sandbox works differently)

Binary directory owned by root/admin?
  → NO --no-sandbox (system install, sandbox works)
  → This prevents the white screen bug on system installs!

chrome-sandbox has SUID bit (4xxx)?
  → NO --no-sandbox (SUID sandbox works)

Otherwise:
  → YES --no-sandbox (user-space install, no SUID)
```

---

## Configuration

Edit `~/.zcode-wrapper.conf` to override defaults:

```bash
# Binary override (non-standard install location)
export ZCODE_BIN="/custom/path/to/zcode"

# Timeouts
export BASH_DEFAULT_TIMEOUT_MS=3000000
export POWERSHELL_DEFAULT_TIMEOUT_MS=3000000

# Feature flags
export AGENT_TEAMS=1
export FORK_SUBAGENT=1
export TOOL_STREAMING=1

# Concurrency
export MAX_ASYNC_PARALLEL_TOOL_CALLS=20

# macOS: use `open` for .app bundle
export ZCODE_USE_OPEN=0
```

On Windows, use `KEY=VALUE` format (no `export` prefix).

---

## Platform-Specific Notes

### Linux

**Supported installs:**
- System (deb): `/opt/ZCode/zcode`
- User-space: `~/.local/opt/zcode/opt/ZCode/zcode`

**Files installed:**
- Wrapper replaces the `zcode` binary (original backed up as `zcode.real`)
- Desktop file: `~/.local/share/applications/zcode.desktop`

### macOS

**Supported installs:**
- System: `/Applications/ZCode.app/Contents/MacOS/ZCode`
- User: `~/Applications/ZCode.app/Contents/MacOS/ZCode`

**Note:** Replacing the binary may invalidate code signing. Run:
```bash
codesign --force --deep --sign - /Applications/ZCode.app
```

### Windows

**Supported installs:**
- Per-user: `%LOCALAPPDATA%\Programs\ZCode\ZCode.exe`
- System: `C:\Program Files\ZCode\ZCode.exe`

**Files installed:**
- `zcode-wrapper.ps1` and `zcode-wrapper.bat` placed alongside `ZCode.exe`
- Start Menu shortcut updated to use the wrapper

---

## Uninstall

### Linux / macOS
```bash
./install.sh --uninstall
```

### Windows
```powershell
.\install.ps1 -Uninstall
```

---

## Troubleshooting

### White screen / blank window
**Cause:** `--no-sandbox` passed to a system install.
**Fix:** The v2 wrapper handles this automatically. Re-run `./install.sh`.

### Icon doesn't launch
**Cause:** Desktop file points to wrong path.
**Fix:** Re-run `./install.sh` to regenerate the desktop file.

### Wrapper overwritten after update
**Cause:** ZCode auto-updater replaced the wrapper.
**Fix:** `DISABLE_AUTOUPDATER=1` prevents this. If overwritten, re-run install.

### Binary not found
**Fix:** Set `ZCODE_BIN=/path/to/zcode` in `~/.zcode-wrapper.conf`.

### Windows execution policy error
**Fix:** The `.bat` launcher uses `-ExecutionPolicy Bypass` per-invocation. If blocked by enterprise policy, run:
```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

---

## File Layout

```
zcode-claude-optimizer/
├── zcode-wrapper.sh     # Universal wrapper (Linux + macOS)
├── zcode-wrapper.ps1    # PowerShell wrapper (Windows)
├── zcode-wrapper.bat    # Batch launcher (Windows)
├── install.sh           # Install script (Linux + macOS)
├── install.ps1          # Install script (Windows)
├── zcode.desktop        # Desktop entry template (Linux)
└── README.md            # This file
```

---

## License

MIT
