@echo off
chcp 1251 >nul
cd /d "%~dp0"
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-Content tauri.conf.json -Raw | ConvertFrom-Json).version"`) do set "CUR_VER=%%i"
set /p "VER=Укажите версию (последняя: %CUR_VER%): "
if "%VER%"=="" (
  echo [ОШИБКА] Версия не указана.
  pause
  exit /b 1
)
set "NOTES="
set /p "NOTES=Что нового (через ; для списка, или Enter — взять из коммитов): "
powershell -NoProfile -Command "$c = Get-Content tauri.conf.json -Raw | ConvertFrom-Json; $c.version = '%VER%'; [System.IO.File]::WriteAllText((Resolve-Path 'tauri.conf.json'), ($c | ConvertTo-Json -Depth 10) + [Environment]::NewLine); $cargo = Get-Content Cargo.toml -Raw; $cargo = [regex]::Replace($cargo, '(?m)^version\s*=\s*\".*?\"', 'version = \"%VER%\"', 1); [System.IO.File]::WriteAllText((Resolve-Path 'Cargo.toml'), $cargo); $n = $env:NOTES; if ($n -and $n.Trim()) { $items = $n.Split(';') | ForEach-Object { $_.Trim() } | Where-Object { $_ }; $md = ($items | ForEach-Object { '- ' + $_ }) -join [Environment]::NewLine; [System.IO.File]::WriteAllText((Join-Path (Get-Location) 'RELEASE_NOTES.md'), $md + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false)); } elseif (Test-Path 'RELEASE_NOTES.md') { Remove-Item 'RELEASE_NOTES.md' -Force; }"
git add -A
git commit -m "Release v%VER%"
git tag "v%VER%"
git push
git push origin "v%VER%"
echo.
echo [ГОТОВО] Тег v%VER% отправлен на GitHub! Сборка появится в Releases через ~5 минут.
pause
