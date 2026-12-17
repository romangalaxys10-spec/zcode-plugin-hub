# =============================================================================
# ZCode Desktop Wrapper — Install Script (Windows)
# =============================================================================
# Idempotent install script that detects ZCode installations and sets up the
# wrapper. Safe to re-run.
#
# Usage:  .\install.ps1 [-Uninstall]
# =============================================================================

param(
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Write-Info  { param($msg) Write-Host "[INFO]  $msg" -ForegroundColor Green }
function Write-Warn  { param($msg) Write-Host "[WARN]  $msg" -ForegroundColor Yellow }
function Write-Err   { param($msg) Write-Host "[ERROR] $msg" -ForegroundColor Red }

# ===========================================================================
# Uninstall
# ===========================================================================
if ($Uninstall) {
    Write-Info "Uninstalling ZCode wrapper..."

    # Remove wrapper files from known locations
    $locations = @(
        (Join-Path $env:LOCALAPPDATA "Programs\ZCode"),
        (Join-Path $env:ProgramFiles "ZCode"),
        (Join-Path ${env:ProgramFiles(x86)} "ZCode")
    )

    foreach ($loc in $locations) {
        $batFile = Join-Path $loc "zcode-wrapper.bat"
        $psFile  = Join-Path $loc "zcode-wrapper.ps1"
        if (Test-Path $batFile) { Remove-Item $batFile -Force; Write-Info "Removed $batFile" }
        if (Test-Path $psFile)  { Remove-Item $psFile -Force;  Write-Info "Removed $psFile" }
    }

    # Remove Start Menu shortcut
    $shortcutPath = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\ZCode (Wrapped).lnk"
    if (Test-Path $shortcutPath) {
        Remove-Item $shortcutPath -Force
        Write-Info "Removed Start Menu shortcut"
    }

    # Remove config
    $configFile = Join-Path $HOME ".zcode-wrapper.conf"
    if (Test-Path $configFile) {
        $answer = Read-Host "Remove config file $configFile? [y/N]"
        if ($answer -match '^[Yy]') {
            Remove-Item $configFile -Force
            Write-Info "Removed config file"
        }
    }

    Write-Info "Uninstall complete."
    return
}

# ===========================================================================
# Find ZCode installations
# ===========================================================================
$installations = @()

$candidates = @(
    @{ Path = Join-Path $env:LOCALAPPDATA "Programs\ZCode\ZCode.exe"; Type = "user" },
    @{ Path = Join-Path $env:ProgramFiles "ZCode\ZCode.exe";          Type = "system" },
    @{ Path = Join-Path ${env:ProgramFiles(x86)} "ZCode\ZCode.exe";   Type = "system32" }
)

foreach ($c in $candidates) {
    if ($c.Path -and (Test-Path $c.Path)) {
        $installations += $c
    }
}

if ($installations.Count -eq 0) {
    Write-Err "No ZCode installation found."
    Write-Err "Install ZCode Desktop first, then re-run this script."
    exit 1
}

Write-Info "Found $($installations.Count) installation(s):"
foreach ($inst in $installations) {
    Write-Host "  [$($inst.Type)] $($inst.Path)"
}

# ===========================================================================
# Install wrapper files
# ===========================================================================
$wrapperPs1 = Join-Path $scriptDir "zcode-wrapper.ps1"
$wrapperBat = Join-Path $scriptDir "zcode-wrapper.bat"

if (-not (Test-Path $wrapperPs1)) {
    Write-Err "zcode-wrapper.ps1 not found in $scriptDir"
    exit 1
}
if (-not (Test-Path $wrapperBat)) {
    Write-Err "zcode-wrapper.bat not found in $scriptDir"
    exit 1
}

foreach ($inst in $installations) {
    $installDir = Split-Path -Parent $inst.Path
    Write-Info "Installing wrapper to: $installDir"

    try {
        Copy-Item $wrapperPs1 (Join-Path $installDir "zcode-wrapper.ps1") -Force
        Copy-Item $wrapperBat (Join-Path $installDir "zcode-wrapper.bat") -Force
        Write-Info "  Wrapper files installed successfully"
    } catch {
        # Might need elevation for system installs
        Write-Warn "  Permission denied. Trying as Administrator..."
        $copyCmd = @"
Copy-Item '$wrapperPs1' '$(Join-Path $installDir "zcode-wrapper.ps1")' -Force
Copy-Item '$wrapperBat' '$(Join-Path $installDir "zcode-wrapper.bat")' -Force
"@
        Start-Process powershell.exe -ArgumentList "-NoProfile -Command `"$copyCmd`"" -Verb RunAs -Wait
        Write-Info "  Wrapper files installed (elevated)"
    }
}

# ===========================================================================
# Create Start Menu shortcut
# ===========================================================================
$primaryInstall = $installations[0]
$primaryDir = Split-Path -Parent $primaryInstall.Path
$batPath = Join-Path $primaryDir "zcode-wrapper.bat"
$exePath = $primaryInstall.Path

$shortcutDir = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
$shortcutPath = Join-Path $shortcutDir "ZCode.lnk"

try {
    $WshShell = New-Object -ComObject WScript.Shell
    $shortcut = $WshShell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $batPath
    $shortcut.WorkingDirectory = $primaryDir
    $shortcut.IconLocation = $exePath
    $shortcut.Description = "ZCode Desktop (Optimized Wrapper)"
    $shortcut.Save()
    Write-Info "Start Menu shortcut created: $shortcutPath"
} catch {
    Write-Warn "Could not create Start Menu shortcut: $_"
}

# ===========================================================================
# Config file template
# ===========================================================================
$configFile = Join-Path $HOME ".zcode-wrapper.conf"
if (-not (Test-Path $configFile)) {
    @'
# =============================================================================
# ZCode Wrapper Configuration
# =============================================================================
# Uncomment and modify to override default values.
# Format: KEY=VALUE (no 'export' prefix needed on Windows)
# =============================================================================

# --- Binary override (if ZCode is installed in a non-standard location) ---
# ZCODE_BIN=C:\custom\path\to\ZCode.exe

# --- Timeouts (prevent premature bash/powershell tool kills) ---
# BASH_DEFAULT_TIMEOUT_MS=3000000
# POWERSHELL_DEFAULT_TIMEOUT_MS=3000000

# --- Telemetry ---
# DISABLE_TELEMETRY=1
# DISABLE_AUTOUPDATER=1

# --- Feature flags ---
# AGENT_TEAMS=1
# FORK_SUBAGENT=1
# TOOL_STREAMING=1

# --- Concurrency ---
# MAX_ASYNC_PARALLEL_TOOL_CALLS=20
'@ | Out-File -FilePath $configFile -Encoding UTF8
    Write-Info "Config template created: $configFile"
} else {
    Write-Info "Config file already exists: $configFile (skipped)"
}

# ===========================================================================
# Summary
# ===========================================================================
Write-Host ""
Write-Info "========================================="
Write-Info " ZCode Wrapper installed successfully!"
Write-Info "========================================="
Write-Host ""
Write-Info "To launch ZCode:"
Write-Info "  * Click ZCode in the Start Menu"
Write-Info "  * Or run: & '$batPath'"
Write-Host ""
Write-Info "To customize: edit $configFile"
Write-Info "To uninstall: .\install.ps1 -Uninstall"
