@echo off
chcp 1251 >nul
cd /d "%~dp0"
powershell -NoProfile -Command "Stop-Process -Name mc-launcher -Force -ErrorAction SilentlyContinue"
if exist "target\release\nsis" rmdir /s /q "target\release\nsis"
cargo tauri build --bundles nsis --config "{\"bundle\":{\"createUpdaterArtifacts\":false}}"
if errorlevel 1 (
  echo.
  echo [ОШИБКА] Сборка не удалась!
  pause
  exit /b 1
)
echo.
echo [ГОТОВО] Открываю свежий Planet Craft Setup...
start "" "%~dp0target\release\bundle\nsis"
pause
