@echo off
chcp 65001 >nul
title Planet Craft - Dev режим
cd /d "%~dp0"

taskkill /F /IM mc-launcher.exe >nul 2>&1
call cargo tauri dev
if errorlevel 1 (
    echo.
    echo [ОШИБКА] Приложение завершилось с ошибкой.
    pause
)
