@echo off
chcp 65001 >nul
title Planet Craft - Релиз на GitHub
cd /d "%~dp0"

set "CUR_VER="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-Content tauri.conf.json -Raw | ConvertFrom-Json).version"`) do set "CUR_VER=%%i"

:ASK_VER
set "VER="
set /p "VER=Укажите новую версию (последняя: %CUR_VER%): "
if defined VER set "VER=%VER: =%"

if not defined VER (
    echo [ОШИБКА] Версия не указана.
    goto ASK_VER
)

if /I "%VER:~0,1%"=="v" set "VER=%VER:~1%"

git rev-parse "v%VER%" >nul 2>&1
if not errorlevel 1 (
    echo [ОШИБКА] Тег v%VER% уже существует! Укажите другую версию.
    goto ASK_VER
)

set "NOTES="
set /p "NOTES=Что нового (через ; для списка, или Enter — взять из коммитов): "

echo [1/4] Обновление версии в tauri.conf.json и Cargo.toml...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ver = $env:VER; $utf8NoBom = New-Object System.Text.UTF8Encoding($false); $confPath = (Resolve-Path 'tauri.conf.json').Path; $conf = [System.IO.File]::ReadAllText($confPath); $conf = [regex]::Replace($conf, '(\x22version\x22\s*:\s*\x22).*?(\x22)', '${1}' + $ver + '${2}', 1); [System.IO.File]::WriteAllText($confPath, $conf, $utf8NoBom); $cargoPath = (Resolve-Path 'Cargo.toml').Path; $cargo = [System.IO.File]::ReadAllText($cargoPath); $cargo = [regex]::Replace($cargo, '(?m)^(version\s*=\s*\x22).*?(\x22)', '${1}' + $ver + '${2}', 1); [System.IO.File]::WriteAllText($cargoPath, $cargo, $utf8NoBom); $n = $env:NOTES; if ($n -and $n.Trim()) { $items = $n.Split(';') | ForEach-Object { $_.Trim() } | Where-Object { $_ }; $md = ($items | ForEach-Object { '- ' + $_ }) -join [Environment]::NewLine; [System.IO.File]::WriteAllText((Join-Path (Get-Location) 'RELEASE_NOTES.md'), $md + [Environment]::NewLine, $utf8NoBom); } elseif (Test-Path 'RELEASE_NOTES.md') { Remove-Item 'RELEASE_NOTES.md' -Force; }"
if errorlevel 1 (
    echo [ОШИБКА] Не удалось обновить файлы версии!
    pause
    exit /b 1
)

echo [2/4] Подготовка коммита...
git add -A
git commit -m "Release v%VER%"
if errorlevel 1 (
    echo [ОШИБКА] Не удалось создать коммит.
    pause
    exit /b 1
)

echo [3/4] Создание тега v%VER%...
git tag "v%VER%"

echo [4/4] Отправка на GitHub...
git push
if errorlevel 1 (
    echo [ОШИБКА] Ошибка при git push!
    pause
    exit /b 1
)
git push origin "v%VER%"
if errorlevel 1 (
    echo [ОШИБКА] Ошибка при отправке тега v%VER%!
    pause
    exit /b 1
)

echo.
echo [ГОТОВО] Тег v%VER% отправлен на GitHub! Сборка появится в Releases через ~5 минут.
pause