@echo off
setlocal EnableExtensions EnableDelayedExpansion
title WTIDE Mod - War Thunder Localization CLI

set "CLI_BIN="

if exist "%~dp0wtide-cli.exe" (
    set "CLI_BIN=%~dp0wtide-cli.exe"
) else if exist "%~dp0build\wtide-cli.exe" (
    set "CLI_BIN=%~dp0build\wtide-cli.exe"
) else if exist "%~dp0target\release\wtlm-cli.exe" (
    set "CLI_BIN=%~dp0target\release\wtlm-cli.exe"
) else if exist "%LOCALAPPDATA%\WTIDE\wtide-cli.exe" (
    set "CLI_BIN=%LOCALAPPDATA%\WTIDE\wtide-cli.exe"
)

if defined CLI_BIN goto :run

echo.
echo  [WTIDE] CLI engine not found locally. Downloading wtide-cli.exe from GitHub...
echo.
if not exist "%LOCALAPPDATA%\WTIDE" mkdir "%LOCALAPPDATA%\WTIDE" >nul 2>&1
set "CLI_BIN=%LOCALAPPDATA%\WTIDE\wtide-cli.exe"
curl.exe -fsSL "https://github.com/samuelffer/wtide-mod/raw/antigravity/build/wtide-cli.exe" -o "%CLI_BIN%"
if errorlevel 1 (
    echo  [ERROR] Could not download wtide-cli.exe. Check your internet connection.
    pause
    exit /b 1
)

:run
"%CLI_BIN%" %*
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
    echo.
    pause
)
exit /b %EXIT_CODE%
