#!/usr/bin/env bash
# =============================================================================
# ZCode Desktop Wrapper — Install Script (Linux + macOS)
# =============================================================================
# Idempotent install script that detects ZCode installations and sets up the
# wrapper. Safe to re-run.
#
# Usage:  ./install.sh [--uninstall]
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WRAPPER_SRC="$SCRIPT_DIR/zcode-wrapper.sh"
CONFIG_TEMPLATE="$HOME/.zcode-wrapper.conf"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

info()  { echo -e "${GREEN}[INFO]${NC}  $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*" >&2; }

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
PLATFORM="$(detect_platform)"

# ===========================================================================
# Uninstall
# ===========================================================================
if [ "${1:-}" = "--uninstall" ]; then
    info "Uninstalling ZCode wrapper..."

    if [ "$PLATFORM" = "linux" ]; then
        # Restore system install
        if [ -f "/opt/ZCode/zcode.real" ]; then
            if [ ! -w "/opt/ZCode" ]; then
                warn "System install detected. Re-running with sudo..."
                exec sudo "$0" --uninstall
            fi
            mv /opt/ZCode/zcode.real /opt/ZCode/zcode
            info "Restored /opt/ZCode/zcode from backup"
        fi

        # Restore user-space install
        if [ -f "$HOME/.local/opt/zcode/opt/ZCode/zcode.real" ]; then
            mv "$HOME/.local/opt/zcode/opt/ZCode/zcode.real" \
               "$HOME/.local/opt/zcode/opt/ZCode/zcode"
            info "Restored user-space binary"
        fi

        # Remove user desktop file (let system one take over)
        if [ -f "$HOME/.local/share/applications/zcode.desktop" ]; then
            rm "$HOME/.local/share/applications/zcode.desktop"
            info "Removed user desktop file"
        fi
    fi

    # Remove config (ask first)
    if [ -f "$CONFIG_TEMPLATE" ]; then
        read -rp "Remove config file $CONFIG_TEMPLATE? [y/N] " answer
        if [[ "$answer" =~ ^[Yy] ]]; then
            rm "$CONFIG_TEMPLATE"
            info "Removed config file"
        fi
    fi

    info "Uninstall complete."
    exit 0
fi

# ===========================================================================
# Pre-flight checks
# ===========================================================================
if [ ! -f "$WRAPPER_SRC" ]; then
    error "Wrapper script not found at $WRAPPER_SRC"
    error "Make sure you run this from the repo directory."
    exit 1
fi

# ===========================================================================
# Find ZCode installations
# ===========================================================================
INSTALLATIONS=()

if [ "$PLATFORM" = "linux" ]; then
    # System install (deb)
    if [ -f "/opt/ZCode/zcode" ] && file /opt/ZCode/zcode | grep -q "ELF"; then
        INSTALLATIONS+=("/opt/ZCode/zcode:system")
    fi
    # User-space install
    if [ -f "$HOME/.local/opt/zcode/opt/ZCode/zcode" ]; then
        if file "$HOME/.local/opt/zcode/opt/ZCode/zcode" | grep -q "ELF"; then
            INSTALLATIONS+=("$HOME/.local/opt/zcode/opt/ZCode/zcode:user")
        fi
    fi
    # Also check if zcode.real exists (already wrapped)
    if [ -f "$HOME/.local/opt/zcode/opt/ZCode/zcode.real" ]; then
        INSTALLATIONS+=("$HOME/.local/opt/zcode/opt/ZCode/zcode:user-already-wrapped")
    fi
elif [ "$PLATFORM" = "macos" ]; then
    if [ -f "/Applications/ZCode.app/Contents/MacOS/ZCode" ]; then
        INSTALLATIONS+=("/Applications/ZCode.app/Contents/MacOS/ZCode:system")
    fi
    if [ -f "$HOME/Applications/ZCode.app/Contents/MacOS/ZCode" ]; then
        INSTALLATIONS+=("$HOME/Applications/ZCode.app/Contents/MacOS/ZCode:user")
    fi
fi

if [ ${#INSTALLATIONS[@]} -eq 0 ]; then
    error "No ZCode installation found."
    error "Install ZCode Desktop first, then re-run this script."
    exit 1
fi

info "Found ${#INSTALLATIONS[@]} installation(s):"
for inst in "${INSTALLATIONS[@]}"; do
    IFS=':' read -r path type <<< "$inst"
    echo "  [$type] $path"
done

# ===========================================================================
# Install wrapper for each installation
# ===========================================================================
install_wrapper() {
    local binary_path="$1"
    local install_type="$2"
    local bin_dir
    bin_dir="$(dirname "$binary_path")"

    info "Installing wrapper for: $binary_path ($install_type)"

    # Handle already-wrapped installations
    if [ "$install_type" = "user-already-wrapped" ]; then
        info "Wrapper already in place, updating script..."
        cp "$WRAPPER_SRC" "${binary_path}"
        chmod +x "${binary_path}"
        return 0
    fi

    # Check if binary is already a wrapper (not ELF/Mach-O)
    if ! file "$binary_path" | grep -qE "ELF|Mach-O"; then
        warn "  Binary is not an ELF/Mach-O executable (may already be a wrapper)"
        warn "  Updating wrapper script in place..."
        cp "$WRAPPER_SRC" "$binary_path"
        chmod +x "$binary_path"
        return 0
    fi

    # Need write permission
    if [ ! -w "$bin_dir" ]; then
        if [ "$install_type" = "system" ]; then
            warn "  No write permission for $bin_dir. Re-running with sudo..."
            sudo cp "$WRAPPER_SRC" "$binary_path.wrapper"
            sudo mv "$binary_path" "${binary_path}.real"
            sudo mv "$binary_path.wrapper" "$binary_path"
            sudo chmod +x "$binary_path"
        else
            error "  Cannot write to $bin_dir"
            return 1
        fi
    else
        # Backup original binary (only if .real doesn't already exist)
        if [ ! -f "${binary_path}.real" ]; then
            cp "$binary_path" "${binary_path}.real"
            info "  Backed up original binary to ${binary_path}.real"
        else
            info "  Backup already exists at ${binary_path}.real"
        fi

        # Install wrapper
        cp "$WRAPPER_SRC" "$binary_path"
        chmod +x "$binary_path"
    fi

    info "  Wrapper installed successfully"
}

for inst in "${INSTALLATIONS[@]}"; do
    IFS=':' read -r path type <<< "$inst"
    install_wrapper "$path" "$type"
done

# ===========================================================================
# Desktop file (Linux only)
# ===========================================================================
if [ "$PLATFORM" = "linux" ]; then
    DESKTOP_DIR="$HOME/.local/share/applications"
    DESKTOP_FILE="$DESKTOP_DIR/zcode.desktop"

    # Determine which wrapper path to use in the desktop file
    # Prefer system install if it exists, otherwise user-space
    WRAPPER_PATH=""
    for inst in "${INSTALLATIONS[@]}"; do
        IFS=':' read -r path type <<< "$inst"
        if [ "$type" = "system" ] || [ "$type" = "user-already-wrapped" ] || [ "$type" = "user" ]; then
            WRAPPER_PATH="$path"
            # Prefer system install for desktop entry
            if [ "$type" = "system" ]; then
                break
            fi
        fi
    done

    if [ -n "$WRAPPER_PATH" ]; then
        mkdir -p "$DESKTOP_DIR"

        cat > "$DESKTOP_FILE" << DESKTOP
[Desktop Entry]
Name=ZCode
Comment=ZCode Desktop App (Optimized Wrapper)
Exec="$WRAPPER_PATH" %U
Terminal=false
Type=Application
Icon=zcode
Categories=Development;
MimeType=x-scheme-handler/zcode;
StartupWMClass=ZCode
StartupNotify=true
DESKTOP

        info "Desktop file updated: $DESKTOP_FILE"
        info "  Exec=$WRAPPER_PATH"

        # Update desktop database
        if command -v update-desktop-database >/dev/null 2>&1; then
            update-desktop-database "$DESKTOP_DIR" 2>/dev/null || true
        fi
    fi
fi

# ===========================================================================
# Config file template
# ===========================================================================
if [ ! -f "$CONFIG_TEMPLATE" ]; then
    cat > "$CONFIG_TEMPLATE" << 'CONF'
# =============================================================================
# ZCode Wrapper Configuration
# =============================================================================
# Uncomment and modify to override default values.
# This file is sourced as bash on Linux/macOS, or parsed as KEY=VALUE on Windows.
#
# Format:  export VARIABLE_NAME=value
# =============================================================================

# --- Binary override (if ZCode is installed in a non-standard location) ---
# export ZCODE_BIN="/custom/path/to/zcode"

# --- Timeouts (prevent premature bash/powershell tool kills) ---
# export BASH_DEFAULT_TIMEOUT_MS=3000000
# export POWERSHELL_DEFAULT_TIMEOUT_MS=3000000

# --- Telemetry ---
# export DISABLE_TELEMETRY=1
# export DISABLE_AUTOUPDATER=1

# --- Feature flags ---
# export AGENT_TEAMS=1
# export FORK_SUBAGENT=1
# export TOOL_STREAMING=1

# --- Shell tool preference (Linux/macOS only) ---
# export CLAUDE_CODE_USE_POWERSHELL_TOOL=false

# --- Concurrency ---
# export MAX_ASYNC_PARALLEL_TOOL_CALLS=20

# --- macOS: use `open` command for .app bundle ---
# export ZCODE_USE_OPEN=0
CONF
    info "Config template created: $CONFIG_TEMPLATE"
else
    info "Config file already exists: $CONFIG_TEMPLATE (skipped)"
fi

# ===========================================================================
# Summary
# ===========================================================================
echo ""
info "========================================="
info " ZCode Wrapper installed successfully!"
info "========================================="
echo ""
info "To launch ZCode:"
if [ "$PLATFORM" = "linux" ]; then
    info "  • Click the ZCode icon in your app launcher"
    info "  • Or run: zcode (from terminal)"
elif [ "$PLATFORM" = "macos" ]; then
    info "  • Click ZCode.app in Finder"
    info "  • Or run: open /Applications/ZCode.app"
fi
echo ""
info "To customize: edit $CONFIG_TEMPLATE"
info "To uninstall: $0 --uninstall"
