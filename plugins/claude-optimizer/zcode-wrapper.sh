#!/usr/bin/env bash
# =============================================================================
# ZCode Desktop Wrapper — Universal (Linux + macOS)
# =============================================================================
# Injects environment variables for Claude Code integration, then launches the
# real ZCode binary. Automatically detects the installation type and only passes
# --no-sandbox when needed (user-space installs without SUID chrome-sandbox).
#
# Install:  Run install.sh (see README.md)
# Config:   ~/.zcode-wrapper.conf  (optional, sourced after defaults)
# =============================================================================
set -euo pipefail

# --- Version marker (used by install.sh for idempotency checks) ---
# WRAPPER_VERSION=2

# ===========================================================================
# Platform detection
# ===========================================================================
detect_platform() {
    case "$(uname -s 2>/dev/null)" in
        Linux*)  echo "linux"  ;;
        Darwin*) echo "macos"  ;;
        *)       echo "unknown"; return 1 ;;
    esac
}
PLATFORM="${ZCODE_PLATFORM:-$(detect_platform)}"

# ===========================================================================
# Portable path resolution (readlink -f doesn't exist on macOS BSD)
# ===========================================================================
resolve_path() {
    local target="$1"
    if readlink -f "$target" 2>/dev/null; then
        return
    elif command -v realpath >/dev/null 2>&1; then
        realpath "$target" 2>/dev/null && return
    elif command -v python3 >/dev/null 2>&1; then
        python3 -c "import os,sys; print(os.path.realpath(sys.argv[1]))" "$target" 2>/dev/null && return
    fi
    # Last resort: return as-is
    echo "$target"
}

# Directory containing this wrapper script (resolved)
SCRIPT_DIR="$(cd "$(dirname "$(resolve_path "$0")")" && pwd)"

# ===========================================================================
# Binary auto-detection
# ===========================================================================
find_zcode_binary() {
    # 1. Explicit override from environment or config file
    if [ -n "${ZCODE_BIN:-}" ] && [ -f "$ZCODE_BIN" ]; then
        echo "$ZCODE_BIN"
        return 0
    fi

    # 2. Same directory as this wrapper — look for renamed binary (zcode.real)
    if [ -f "$SCRIPT_DIR/zcode.real" ]; then
        echo "$SCRIPT_DIR/zcode.real"
        return 0
    fi

    # Build candidate list per platform
    local candidates=()
    if [ "$PLATFORM" = "linux" ]; then
        candidates=(
            "/opt/ZCode/zcode"
            "$HOME/.local/opt/zcode/opt/ZCode/zcode.real"
            "$HOME/.local/opt/zcode/opt/ZCode/zcode"
            "/usr/bin/zcode"
        )
    elif [ "$PLATFORM" = "macos" ]; then
        candidates=(
            "/Applications/ZCode.app/Contents/MacOS/ZCode"
            "$HOME/Applications/ZCode.app/Contents/MacOS/ZCode"
        )
    fi

    for candidate in "${candidates[@]}"; do
        # Skip if this IS the wrapper (avoid infinite loop)
        local resolved
        resolved="$(resolve_path "$candidate" 2>/dev/null)" || continue
        if [ "$resolved" = "$(resolve_path "$0" 2>/dev/null)" ]; then
            continue
        fi
        if [ -f "$candidate" ]; then
            # Verify it's a real binary, not another wrapper script
            if file "$candidate" 2>/dev/null | grep -qE "ELF|Mach-O"; then
                echo "$candidate"
                return 0
            fi
        fi
    done

    return 1
}

REAL_BINARY="$(find_zcode_binary)" || {
    echo "ERROR: ZCode binary not found." >&2
    echo "  Platform:   $PLATFORM" >&2
    echo "  Script dir: $SCRIPT_DIR" >&2
    echo "  Searched:   standard install paths" >&2
    echo "" >&2
    echo "  Set ZCODE_BIN=/path/to/zcode in ~/.zcode-wrapper.conf to override." >&2
    exit 1
}

# ===========================================================================
# Sandbox detection — only use --no-sandbox when the Electron sandbox can't work
# ===========================================================================
should_use_no_sandbox() {
    # macOS: sandbox works differently, never need --no-sandbox
    if [ "$PLATFORM" = "macos" ]; then
        return 1
    fi

    local bin_dir
    bin_dir="$(dirname "$REAL_BINARY")"
    local sandbox_bin="$bin_dir/chrome-sandbox"

    # No chrome-sandbox binary → nothing to worry about
    if [ ! -f "$sandbox_bin" ]; then
        return 1
    fi

    # Check directory ownership — root-owned = system install
    local owner
    owner="$(stat -c '%U' "$bin_dir" 2>/dev/null || stat -f '%Su' "$bin_dir" 2>/dev/null)" || true

    if [ "$owner" = "root" ]; then
        # System install: do NOT use --no-sandbox (causes white screen on Wayland)
        return 1
    fi

    # User-owned install: check if chrome-sandbox has SUID bit (mode 4xxx)
    local perms
    perms="$(stat -c '%a' "$sandbox_bin" 2>/dev/null || stat -f '%Lp' "$sandbox_bin" 2>/dev/null)" || true

    if [ -n "$perms" ] && [ "${perms:0:1}" = "4" ]; then
        # SUID is set → sandbox will work normally
        return 1
    fi

    # User-owned, no SUID → must use --no-sandbox
    return 0
}

# ===========================================================================
# Environment variables — Claude Code integration + optimizations
# ===========================================================================

# Timeouts (prevent premature bash/powershell tool kills)
export BASH_DEFAULT_TIMEOUT_MS="${BASH_DEFAULT_TIMEOUT_MS:-3000000}"
export POWERSHELL_DEFAULT_TIMEOUT_MS="${POWERSHELL_DEFAULT_TIMEOUT_MS:-3000000}"

# Telemetry
export DISABLE_TELEMETRY="${DISABLE_TELEMETRY:-1}"
export DISABLE_AUTOUPDATER="${DISABLE_AUTOUPDATER:-1}"

# Feature flags
export AGENT_TEAMS="${AGENT_TEAMS:-1}"
export FORK_SUBAGENT="${FORK_SUBAGENT:-1}"
export TOOL_STREAMING="${TOOL_STREAMING:-1}"

# Concurrency
export MAX_ASYNC_PARALLEL_TOOL_CALLS="${MAX_ASYNC_PARALLEL_TOOL_CALLS:-20}"

# Shell tool preference (Linux/macOS: prefer bash over PowerShell)
if [ "$PLATFORM" = "linux" ] || [ "$PLATFORM" = "macos" ]; then
    export CLAUDE_CODE_USE_POWERSHELL_TOOL="${CLAUDE_CODE_USE_POWERSHELL_TOOL:-false}"
fi

# ===========================================================================
# User config file (sourced AFTER defaults → user values override)
# ===========================================================================
CONFIG_FILE="${ZCODE_WRAPPER_CONF:-$HOME/.zcode-wrapper.conf}"
if [ -f "$CONFIG_FILE" ]; then
    # shellcheck disable=SC1090
    source "$CONFIG_FILE"
fi

# ===========================================================================
# Build arguments and launch
# ===========================================================================
EXTRA_ARGS=()

if should_use_no_sandbox; then
    EXTRA_ARGS+=("--no-sandbox")
fi

# macOS: optionally use `open` for .app bundle launches
if [ "$PLATFORM" = "macos" ] && [ "${ZCODE_USE_OPEN:-0}" = "1" ] && [ -d "/Applications/ZCode.app" ]; then
    exec open -a "/Applications/ZCode.app" --args "${EXTRA_ARGS[@]}" "$@"
else
    exec "$REAL_BINARY" "${EXTRA_ARGS[@]}" "$@"
fi
