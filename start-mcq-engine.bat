@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"

if not exist ".next\BUILD_ID" (
    echo Production build not found. Running npm run build...
    call npm run build
    if errorlevel 1 (
        echo Build failed.
        pause
        exit /b 1
    )
)

for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" (
        echo Freeing port 3000 ^(stopping PID %%a^)...
        taskkill /PID %%a /F >nul 2>&1
    )
)

net session >nul 2>&1
if not errorlevel 1 (
    echo Resetting winnat port reservations...
    net stop winnat >nul 2>&1
    net start winnat >nul 2>&1
)

echo Starting MCQ Live Exam ^& Practice Engine on http://localhost:3000 ...
echo Press Ctrl+C or close this window to stop the server.
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"
call npm run start

if errorlevel 1 (
    echo.
    echo Server failed to start. If port 3000 is reserved by Windows, right-click this .bat and choose "Run as administrator".
    pause
)