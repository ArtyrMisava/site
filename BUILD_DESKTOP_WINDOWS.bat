@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
chcp 65001 >nul
title ДУС - сборка приложения для Windows
color 0B
cls

echo ============================================================
echo              Д У С - СБОРКА ПРИЛОЖЕНИЯ WINDOWS
echo ============================================================
echo.
echo Будет создан переносной EXE без установки и прав администратора.
echo Ничего устанавливать в Windows вручную не требуется.
echo Для первой сборки необходимо подключение к интернету.
echo Готовое приложение работает полностью без интернета.
echo.

if not exist "%~dp0package.json" goto source_error

set "DUS_NODE="
set "DUS_NPM_CLI="
set "DUS_NPM_DIR=%~dp0.desktop-tools\npm-10.9.8"

if exist "%~dp0runtime\node.exe" goto bundled_node
goto system_node

:bundled_node
set "DUS_NODE=%~dp0runtime\node.exe"
set "PATH=%~dp0runtime;%PATH%"
if not exist "%~dp0scripts\prepare-portable-npm.cjs" goto source_error
echo [1/5] Подготовка комплектных инструментов сборки...
"%DUS_NODE%" "%~dp0scripts\prepare-portable-npm.cjs" "%DUS_NPM_DIR%"
if errorlevel 1 goto tools_error
set "DUS_NPM_CLI=%DUS_NPM_DIR%\bin\npm-cli.js"
if not exist "%DUS_NPM_CLI%" goto tools_error
goto tools_ready

:system_node
where node >nul 2>&1
if errorlevel 1 goto node_error
where npm.cmd >nul 2>&1
if errorlevel 1 goto node_error
for /f "delims=" %%V in ('node -p "parseInt(process.versions.node,10)"') do set "DUS_NODE_MAJOR=%%V"
if not defined DUS_NODE_MAJOR goto node_error
if %DUS_NODE_MAJOR% LSS 22 goto old_node_error
set "DUS_NODE=node"
echo [1/5] Найдены установленные Node.js и npm.

:tools_ready
echo.
echo [2/5] Установка проверенных зависимостей...
call :run_npm ci --no-audit --no-fund
if errorlevel 1 goto build_error

echo.
echo [3/5] Проверка исходного кода и локального сервера...
call :run_npm run desktop:check
if errorlevel 1 goto build_error

echo.
echo [4/5] Сборка переносного приложения Windows x64...
call :run_npm run desktop:pack:win
if errorlevel 1 goto build_error

set "DUS_EXE="
for %%F in ("%~dp0build\desktop\DUS-*-portable.exe") do set "DUS_EXE=%%~fF"
if not defined DUS_EXE goto build_error
if not exist "%DUS_EXE%" goto build_error

echo.
echo [5/5] Создание контрольной суммы SHA-256...
certutil -hashfile "%DUS_EXE%" SHA256 > "%DUS_EXE%.sha256.txt"
if errorlevel 1 goto build_error

echo.
echo ============================================================
echo                     СБОРКА ЗАВЕРШЕНА
echo ============================================================
echo Готовое приложение:
echo %DUS_EXE%
echo.
echo Контрольная сумма:
echo %DUS_EXE%.sha256.txt
echo.
echo Нажмите любую клавишу, чтобы закрыть окно...
pause >nul
exit /b 0

:source_error
echo ОШИБКА: папка исходного кода ДУС неполная.
echo Повторно распакуйте весь архив и запустите этот файл снова.
goto failed

:node_error
echo ОШИБКА: не найден комплектный runtime\node.exe.
echo Также не найдены установленные Node.js 22 и npm.
echo Повторно распакуйте полный архив ДУС и запустите сборку снова.
goto failed

:old_node_error
echo ОШИБКА: установленная версия Node.js слишком старая.
echo Используйте полный архив ДУС с комплектным runtime\node.exe
echo или установите Node.js 22 или новее.
goto failed

:tools_error
echo.
echo ОШИБКА: не удалось подготовить переносной npm.
echo Проверьте подключение к интернету и повторите сборку.
goto failed

:build_error
echo.
echo ОШИБКА: собрать приложение не удалось.
echo Причина указана выше. Исходные данные и site-data не изменены.

:failed
echo.
echo Нажмите любую клавишу, чтобы закрыть окно...
pause >nul
exit /b 1

:run_npm
if defined DUS_NPM_CLI (
  "%DUS_NODE%" "%DUS_NPM_CLI%" %*
) else (
  call npm.cmd %*
)
exit /b %ERRORLEVEL%
