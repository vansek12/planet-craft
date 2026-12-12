@echo off
chcp 65001 >nul
title MC Launcher - Update & Run
cd /d "C:\Games\mc-launcher" || (
    echo [ERROR] Folder C:\Games\mc-launcher not found!
    pause
    exit /b 1
)

echo [1/5] Stopping mc-launcher.exe if running...
taskkill /F /IM mc-launcher.exe >nul 2>&1

echo [2/5] Looking for latest mc-launcher-update-v*.zip in Downloads...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$z = Get-ChildItem -Path "$env:USERPROFILE\Downloads\mc-launcher-update-v*.zip" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if (-not $z) { Write-Host '[INFO] No update zip found in Downloads, skipping extract.' } else { Write-Host ('[INFO] Extracting ' + $z.Name + '...'); Expand-Archive -Path $z.FullName -DestinationPath 'C:\Games\mc-launcher' -Force }"
if errorlevel 1 (
    echo [ERROR] Failed to extract update archive!
    pause
    exit /b 1
)

echo [3/5] Building frontend (npm run build)...
call npm --prefix frontend run build
if errorlevel 1 (
    echo [ERROR] Frontend build failed!
    pause
    exit /b 1
)

echo [4/5] Updating Rust source timestamps...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Item src\*.rs -ErrorAction SilentlyContinue | ForEach-Object { $_.LastWriteTime = Get-Date }"

echo [5/5] Starting cargo tauri dev...
call cargo tauri dev
if errorlevel 1 (
    echo.
    echo [ERROR] cargo tauri dev exited with an error.
    pause
)
