@echo off
title Linkle - Local Preview Server
color 0B
echo ========================================================
echo   LINKLE - RUNNING LOCAL PREVIEW
echo ========================================================
echo.

if not exist "node_modules" (
  echo [ERROR] Packages not installed yet.
  echo Please double-click 1_SETUP.bat first!
  pause
  exit /b 1
)

echo Starting Linkle on http://localhost:5173 ...
echo (Keep this black window open while testing. Close it to stop.)
echo.
start "" "http://localhost:5173"
call npm run dev
pause
