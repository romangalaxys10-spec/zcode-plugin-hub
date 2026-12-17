# =============================================================================
# ZCode Desktop Wrapper — Windows (PowerShell 5.1+ / 7+)
# =============================================================================
# Injects environment variables for Claude Code integration, then launches the
# real ZCode binary. Automatically detects the installation type.
#
# Install:  Run install.ps1 (see README.md)
# Config:   $HOME\.zcode-wrapper.conf  (optional KEY=VALUE format)
# =============================================================================

# --- Version marker ---
# WRAPPER_VERSION=2

$ErrorActionPreference = "Stop"

# ===========================================================================
# Binary auto-detection
# ===========================================================================
function Find-ZCodeBinary {
    # 1. Explicit override from environment or config
    if ($env:ZCODE_BIN -and (Test-Path $env:ZCODE_BIN)) {
        return $env:ZCODE_BIN
    }

    # 2. Same directory as this script — look for ZCode.exe
    $scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    $localExe = Join-Path $scriptDir "ZCode.exe"
    if (Test-Path $localExe) {
        return $localExe
    }

    # 3. Standard install locations (ordered by priority)
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA "Programs\ZCode\ZCode.exe"),    # Per-user install
        (Join-Path $env:ProgramFiles "ZCode\ZCode.exe"),              # System install (64-bit)
        (Join-Path ${env:ProgramFiles(x86)} "ZCode\ZCode.exe")       # System install (32-bit)
    )

    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path $candidate)) {
            return $candidate
        }
    }

    return $null
}

$realBinary = Find-ZCodeBinary
if (-not $realBinary) {
    Write-Error @"
ZCode binary not found.
  Searched: LOCALAPPDATA\Programs\ZCode, Program Files\ZCode
  Set ZCODE_BIN=C:\path\to\ZCode.exe in `$HOME\.zcode-wrapper.conf to override.
"@
    exit 1
}

# ===========================================================================
# Sandbox detection — only use --no-sandbox for user-space installs
# ===========================================================================
function Test-ShouldUseNoSandbox {
    $binDir = Split-Path -Parent $realBinary

    # Check if the install directory is writable by current user (user-space install)
    try {
        $acl = Get-Acl $binDir
        $currentUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
        $isUserInstall = ($acl.Owner -eq $currentUser)

        if ($isUserInstall) {
            # User-space install: use --no-sandbox (sandbox process can't elevate)
            return $true
        }
    } catch {
        # If we can't determine ownership, assume system install (safer default)
    }

    # System install (Program Files, owned by SYSTEM/Administrators): sandbox works
    return $false
}

# ===========================================================================
# Environment variables — Claude Code integration + optimizations
# ===========================================================================

# Timeouts (prevent premature bash/powershell tool kills)
if (-not $env:BASH_DEFAULT_TIMEOUT_MS) { $env:BASH_DEFAULT_TIMEOUT_MS = "3000000" }
if (-not $env:POWERSHELL_DEFAULT_TIMEOUT_MS) { $env:POWERSHELL_DEFAULT_TIMEOUT_MS = "3000000" }

# Telemetry
if (-not $env:DISABLE_TELEMETRY) { $env:DISABLE_TELEMETRY = "1" }
if (-not $env:DISABLE_AUTOUPDATER) { $env:DISABLE_AUTOUPDATER = "1" }

# Feature flags
if (-not $env:AGENT_TEAMS) { $env:AGENT_TEAMS = "1" }
if (-not $env:FORK_SUBAGENT) { $env:FORK_SUBAGENT = "1" }
if (-not $env:TOOL_STREAMING) { $env:TOOL_STREAMING = "1" }

# Concurrency
if (-not $env:MAX_ASYNC_PARALLEL_TOOL_CALLS) { $env:MAX_ASYNC_PARALLEL_TOOL_CALLS = "20" }

# Note: CLAUDE_CODE_USE_POWERSHELL_TOOL is NOT set on Windows (PowerShell is native)

# ===========================================================================
# User config file (loaded AFTER defaults → user values override)
# ===========================================================================
$configFile = Join-Path $HOME ".zcode-wrapper.conf"
if (Test-Path $configFile) {
    Get-Content $configFile | ForEach-Object {
        $line = $_.Trim()
        # Skip empty lines and comments
        if ($line -and $line -notmatch '^\s*#') {
            if ($line -match '^([^=]+)=(.*)$') {
                $key = $matches[1].Trim()
                $value = $matches[2].Trim()
                # Remove surrounding quotes if present
                $value = $value -replace '^["'']|["'']$', ''
                [System.Environment]::SetEnvironmentVariable($key, $value, "Process")
            }
        }
    }
}

# ===========================================================================
# Build arguments and launch
# ===========================================================================
$allArgs = @()

if (Test-ShouldUseNoSandbox) {
    $allArgs += "--no-sandbox"
}

# Pass through all arguments from the command line
$allArgs += $args

# Launch ZCode (use & call operator to stay as parent process)
& $realBinary @allArgs
