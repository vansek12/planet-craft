@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if /I "%~1"=="--check" goto CHECK
if /I "%~1"=="/check" goto CHECK
if not "%~1"=="" (
    echo Usage: start.bat [--check]
    exit /b 2
)
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\planet-craft.ps1" -Action "start"
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" pause
exit /b %RC%
:CHECK
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\planet-craft.ps1" -Action "start" -Check
exit /b %ERRORLEVEL%
