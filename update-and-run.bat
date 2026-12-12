@echo off
chcp 65001 >nul
title Planet Craft - Обновление и запуск
cd /d "C:\Games\mc-launcher" || (
    echo [ОШИБКА] Папка C:\Games\mc-launcher не найдена!
    pause
    exit /b 1
)

echo [1/5] Закрытие mc-launcher.exe, если он запущен...
taskkill /F /IM mc-launcher.exe >nul 2>&1

echo [2/5] Поиск последнего архива mc-launcher-update-v*.zip в Загрузках...
set "LATEST_ZIP="
set "LATEST_NAME="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$z = Get-ChildItem -Path \"$env:USERPROFILE\Downloads\mc-launcher-update-v*.zip\" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if ($z) { $z.FullName }"`) do set "LATEST_ZIP=%%i"

if not defined LATEST_ZIP (
    echo [ИНФО] Архив обновления в Загрузках не найден, пропускаю распаковку.
    goto BUILD_STEP
)

for %%F in ("%LATEST_ZIP%") do set "LATEST_NAME=%%~nxF"

set "INSTALLED_NAME="
if exist ".last_update" set /p INSTALLED_NAME=<".last_update"

if /I "%LATEST_NAME%"=="%INSTALLED_NAME%" (
    echo [ИНФО] Обновление %LATEST_NAME% уже установлено. Пропускаю.
    goto BUILD_STEP
)

echo [НАЙДЕНО НОВОЕ ОБНОВЛЕНИЕ] %LATEST_NAME%

:ASK_EXTRACT
set "USER_CHOICE="
set /p "USER_CHOICE=Распаковать обновление? [Y - Да / N или Enter - Пропустить]: "
if defined USER_CHOICE set "USER_CHOICE=%USER_CHOICE: =%"

if not defined USER_CHOICE goto SKIP_EXTRACT
if /I "%USER_CHOICE%"=="N" goto SKIP_EXTRACT
if /I "%USER_CHOICE%"=="Y" goto DO_EXTRACT

echo [ОШИБКА] Введите Y, N или просто нажмите Enter.
goto ASK_EXTRACT

:SKIP_EXTRACT
echo [ИНФО] Распаковка пропущена, используются текущие локальные файлы.
goto BUILD_STEP

:DO_EXTRACT
echo [ИНФО] Распаковка "%LATEST_NAME%"...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Path '%LATEST_ZIP%' -DestinationPath 'C:\Games\mc-launcher' -Force"
if errorlevel 1 (
    echo [ОШИБКА] Не удалось распаковать архив обновления!
    pause
    exit /b 1
)

echo %LATEST_NAME%>".last_update"
echo [ОК] Обновление успешно распаковано!

:BUILD_STEP
echo [3/5] Сборка фронтенда (npm run build)...
call npm --prefix frontend run build
if errorlevel 1 (
    echo [ОШИБКА] Ошибка при сборке фронтенда!
    pause
    exit /b 1
)

echo [4/5] Обновление времени изменения файлов Rust...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Item src\*.rs -ErrorAction SilentlyContinue | ForEach-Object { $_.LastWriteTime = Get-Date }"

echo [5/5] Запуск cargo tauri dev...
call cargo tauri dev
if errorlevel 1 (
    echo.
    echo [ОШИБКА] cargo tauri dev завершился с ошибкой.
    pause
)
