@echo off
REM =============================================================================
REM ZCode Desktop Wrapper Launcher — Windows
REM =============================================================================
REM Calls the PowerShell wrapper script with all arguments passed through.
REM Place this file alongside zcode-wrapper.ps1 in the ZCode install directory,
REM or anywhere on your PATH.
REM =============================================================================

set "SCRIPT_DIR=%~dp0"
set "PS_SCRIPT=%SCRIPT_DIR%zcode-wrapper.ps1"

if not exist "%PS_SCRIPT%" (
    echo ERROR: zcode-wrapper.ps1 not found at %PS_SCRIPT%
    echo Make sure zcode-wrapper.ps1 is in the same directory as this .bat file.
    pause
    exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS_SCRIPT%" %*
