@echo off
chcp 65001 >nul
title Planet Craft - Релизная сборка (NSIS)
cd /d "%~dp0"

echo [1/3] Закрытие запущенного mc-launcher.exe...
powershell -NoProfile -Command "Stop-Process -Name mc-launcher -Force -ErrorAction SilentlyContinue"

echo [2/3] Очистка старых файлов сборки NSIS...
if exist "target\release\nsis" rmdir /s /q "target\release\nsis"
if exist "target\release\bundle\nsis" rmdir /s /q "target\release\bundle\nsis"

echo [3/3] Запуск cargo tauri build...
call cargo tauri build --bundles nsis --config "{\"bundle\":{\"createUpdaterArtifacts\":false}}"
if errorlevel 1 (
    echo.
    echo [ОШИБКА] Сборка не удалась!
    pause
    exit /b 1
)

echo.
echo [ГОТОВО] Сборка завершена! Открываю папку с установщиком...
if exist "%~dp0target\release\bundle\nsis" (
    start "" "%~dp0target\release\bundle\nsis"
) else (
    echo [ПРЕДУПРЕЖДЕНИЕ] Папка target\release\bundle\nsis не найдена.
)
pause
