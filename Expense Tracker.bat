@echo off
title Expense Tracker Launcher
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo Node.js was not found.
    echo Please install Node.js v22.13+ ^(Node 24 LTS recommended^) first.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo First-time setup: installing dependencies...
    call npm install
    if errorlevel 1 (
        echo npm install failed.
        pause
        exit /b 1
    )
)

:: Always stop any previous server on port 3000 so edits never stay stuck
taskkill /fi "WINDOWTITLE eq Expense Tracker Server*" /f /t >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" taskkill /f /pid %%a >nul 2>&1
)

timeout /t 1 /nobreak >nul

echo Starting fresh Expense Tracker server...
start "Expense Tracker Server" /min cmd /c "node --watch server/index.js || pause"

timeout /t 2 /nobreak >nul
start "" "http://localhost:3000"