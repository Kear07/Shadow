@echo off
title Shadow
setlocal enabledelayedexpansion
chcp 65001 >nul 2>&1

:: ── Config ──────────────────────────────────────────────────
set SHADOW_DIR=%~dp0..
set SHADOW_PORT=4080
set WEB_PORT=3001
set LOG_DIR=%SHADOW_DIR%\.shadow-logs
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%"

:: ── ANSI color codes ───────────────────────────────────────
set "R=[91m"
set "G=[92m"
set "Y=[93m"
set "C=[96m"
set "W=[97m"
set "DK=[90m"
set "RST=[0m"

:: ── Clear + Banner ─────────────────────────────────────────
cls
echo.
echo %C%        ___           ___           ___           ___           ___           ___%RST%
echo %C%       /\  \         /\__\         /\  \         /\  \         /\  \         /\__\%RST%
echo %C%      /::\  \       /:/  /        /::\  \       /::\  \       /::\  \       /:/ _/_%RST%
echo %C%     /:/\ \  \     /:/__/        /:/\:\  \     /:/\:\  \     /:/\:\  \     /:/ /\__\%RST%
echo %C%    _\:\~\ \  \   /::\  \       /::\~\:\  \   /:/  \:\__\   /:/  \:\  \   /:/ /:/ _/_%RST%
echo %C%   /\ \:\ \ \__\ /:/\:\  \     /:/\:\ \:\__\ /:/__/ \:|__| /:/__/ \:\__\ /:/_/:/ /\__\%RST%
echo %C%   \:\ \:\ \/__/ \/__\:\  \    \/__\:\/:/  / \:\  \ /:/  / \:\  \ /:/  / \:\/:/ /:/  /%RST%
echo %C%    \:\ \:\__\        \:\  \        \::/  /   \:\  /:/  /   \:\  /:/  /   \::/_/:/  /%RST%
echo %C%     \:\/:/  /         \:\  \       /:/  /     \:\/:/  /     \:\/:/  /     \:\/:/  /%RST%
echo %C%      \::/  /           \:\__\     /:/  /       \::/  /       \::/  /       \::/  /%RST%
echo %C%       \/__/             \/__/     \/__/         \/__/         \/__/         \/__/%RST%
echo.
echo %DK%   ──────────────────────────────────────────────────────────────────────%RST%
echo %W%                          The Ultimate AI Agent%RST%
echo %DK%   ──────────────────────────────────────────────────────────────────────%RST%
echo.

:: ── Check Dependencies ──────────────────────────────────────
set MISSING=0

where git >nul 2>&1
if !errorlevel! neq 0 (
    echo   %Y%[!]%RST% Git not found. Installing via winget...
    winget install --id Git.Git -e --accept-package-agreements --accept-source-agreements >nul 2>&1
    if !errorlevel! neq 0 (
        echo   %R%[x]%RST% Could not install Git. Get it at: https://git-scm.com
        set MISSING=1
    ) else (
        echo   %G%[+]%RST% Git installed. Restart terminal if needed.
    )
)

where go >nul 2>&1
if !errorlevel! neq 0 (
    echo   %Y%[!]%RST% Go not found. Installing via winget...
    winget install --id GoLang.Go -e --accept-package-agreements --accept-source-agreements >nul 2>&1
    if !errorlevel! neq 0 (
        echo   %R%[x]%RST% Could not install Go. Get it at: https://go.dev
        set MISSING=1
    ) else (
        echo   %G%[+]%RST% Go installed. Restart terminal if needed.
    )
)

where node >nul 2>&1
if !errorlevel! neq 0 (
    echo   %Y%[!]%RST% Node.js not found. Installing via winget...
    winget install --id OpenJS.NodeJS.LTS -e --accept-package-agreements --accept-source-agreements >nul 2>&1
    if !errorlevel! neq 0 (
        echo   %R%[x]%RST% Could not install Node.js. Get it at: https://nodejs.org
        set MISSING=1
    ) else (
        echo   %G%[+]%RST% Node.js installed. Restart terminal if needed.
    )
)

if !MISSING!==1 (
    echo.
    echo   %R%Some dependencies are missing. Install them and try again.%RST%
    pause
    exit /b 1
)

:: ── Kill stale processes on our ports ───────────────────────
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":%SHADOW_PORT% " ^| findstr LISTENING 2^>nul') do (
    taskkill /PID %%p /F >nul 2>&1
)
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":%WEB_PORT% " ^| findstr LISTENING 2^>nul') do (
    taskkill /PID %%p /F >nul 2>&1
)

:: ── Boot Sequence ──────────────────────────────────────────

echo   %C%[1/5]%RST% %W%Initializing...%RST%
timeout /t 1 /nobreak >nul

:: ── Start ghost-server ──────────────────────────────────────
echo   %C%[2/5]%RST% %W%Starting ghost-server on :%SHADOW_PORT%%RST%
start /B "" cmd /c "cd /d "%SHADOW_DIR%\server" && go run ./cmd/ghost-server/ --port %SHADOW_PORT% > "%LOG_DIR%\server.log" 2>&1"

:: ── Install deps if needed ──────────────────────────────────
if not exist "%SHADOW_DIR%\web\node_modules" (
    echo   %C%[3/5]%RST% %W%Installing npm dependencies...%RST%
    cd /d "%SHADOW_DIR%\web"
    call npm install --legacy-peer-deps > "%LOG_DIR%\install.log" 2>&1
) else (
    echo   %C%[3/5]%RST% %W%Dependencies ready%RST%
)

:: ── Start Next.js dev ───────────────────────────────────────
echo   %C%[4/5]%RST% %W%Starting Next.js on :%WEB_PORT%%RST%
start /B "" cmd /c "cd /d "%SHADOW_DIR%\web" && call npm run dev > "%LOG_DIR%\web.log" 2>&1"

:: ── Wait for Next.js to be ready ────────────────────────────
echo   %C%[5/5]%RST% %W%Waiting for frontend...%RST%
set READY=0
for /L %%i in (1,1,30) do (
    if !READY!==0 (
        curl -s -o nul http://localhost:%WEB_PORT% >nul 2>&1
        if !errorlevel!==0 (
            set READY=1
        ) else (
            timeout /t 1 /nobreak >nul
        )
    )
)

echo.
echo   %G%  All systems online.%RST%

:: ── Open browser ────────────────────────────────────────────
start "" "http://localhost:%WEB_PORT%"

:: ── Final Banner ────────────────────────────────────────────
echo.
echo %DK%   ┌──────────────────────────────────────────────┐%RST%
echo %DK%   │%RST%                                              %DK%│%RST%
echo %DK%   │%RST%   %G%Shadow is running%RST%                          %DK%│%RST%
echo %DK%   │%RST%                                              %DK%│%RST%
echo %DK%   │%RST%   %W%Frontend%RST%  %DK%→%RST%  %C%http://localhost:%WEB_PORT%%RST%          %DK%│%RST%
echo %DK%   │%RST%   %W%Backend%RST%   %DK%→%RST%  %C%http://localhost:%SHADOW_PORT%%RST%          %DK%│%RST%
echo %DK%   │%RST%   %W%Logs%RST%      %DK%→%RST%  %DK%.shadow-logs/%RST%                  %DK%│%RST%
echo %DK%   │%RST%                                              %DK%│%RST%
echo %DK%   │%RST%   %DK%Press any key to stop.%RST%                    %DK%│%RST%
echo %DK%   │%RST%                                              %DK%│%RST%
echo %DK%   └──────────────────────────────────────────────┘%RST%
echo.
pause >nul

:: ── Cleanup ─────────────────────────────────────────────────
echo.
echo   %Y%Shutting down...%RST%
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":%SHADOW_PORT% " ^| findstr LISTENING 2^>nul') do (
    taskkill /PID %%p /F >nul 2>&1
)
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":%WEB_PORT% " ^| findstr LISTENING 2^>nul') do (
    taskkill /PID %%p /F >nul 2>&1
)
taskkill /IM "node.exe" /F >nul 2>&1
echo   %G%Shadow stopped.%RST%
timeout /t 2 >nul
