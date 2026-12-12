@echo off
chcp 65001 >nul
title Planet Craft - Релиз на GitHub
cd /d "%~dp0"

for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-Content tauri.conf.json -Raw | ConvertFrom-Json).version"`) do set "CUR_VER=%%i"

:ASK_VER
set "VER="
set /p "VER=Укажите новую версию (текущая: %CUR_VER%): "
if defined VER set "VER=%VER: =%"

if not defined VER (
    echo [ОШИБКА] Версия не указана.
    goto ASK_VER
)

:: Убираем букву v в начале, если случайно ввели v1.0.2 вместо 1.0.2
if /I "%VER:~0,1%"=="v" set "VER=%VER:~1%"

:: Проверяем, не занят ли уже такой тег в Git
git rev-parse "v%VER%" >nul 2>&1
if not errorlevel 1 (
    echo [ОШИБКА] Тег v%VER% уже существует! Укажите другую версию.
    goto ASK_VER
)

set "NOTES="
set /p "NOTES=Что нового (через ; для списка, или Enter — взять из коммитов): "

echo [1/4] Обновление версии в tauri.conf.json и Cargo.toml...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ver = '%VER%';" ^
  "$confPath = (Resolve-Path 'tauri.conf.json').Path;" ^
  "$conf = [System.IO.File]::ReadAllText($confPath);" ^
  "$conf = [regex]::Replace($conf, '(\"version\"\s*:\s*\").*?(\")', '${1}' + $ver + '${2}', 1);" ^
  "[System.IO.File]::WriteAllText($confPath, $conf, [System.Text.UTF8Encoding]::new($false));" ^
  "$cargoPath = (Resolve-Path 'Cargo.toml').Path;" ^
  "$cargo = [System.IO.File]::ReadAllText($cargoPath);" ^
  "$cargo = [regex]::Replace($cargo, '(?m)^(version\s*=\s*\").*?(\")', '${1}' + $ver + '${2}', 1);" ^
  "[System.IO.File]::WriteAllText($cargoPath, $cargo, [System.Text.UTF8Encoding]::new($false));" ^
  "$n = $env:NOTES;" ^
  "if ($n -and $n.Trim()) {" ^
  "  $items = $n.Split(';') | ForEach-Object { $_.Trim() } | Where-Object { $_ };" ^
  "  $md = ($items | ForEach-Object { '- ' + $_ }) -join [Environment]::NewLine;" ^
  "  [System.IO.File]::WriteAllText((Join-Path (Get-Location) 'RELEASE_NOTES.md'), $md + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false));" ^
  "} elseif (Test-Path 'RELEASE_NOTES.md') {" ^
  "  Remove-Item 'RELEASE_NOTES.md' -Force;" ^
  "}"

echo [2/4] Подготовка коммита...
git add -A
git commit -m "Release v%VER%"
if errorlevel 1 (
    echo [ОШИБКА] Не удалось создать коммит (возможно, нет изменений).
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
