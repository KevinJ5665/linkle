@echo off
title Linkle - Download Cloud Database Shards
color 0A
echo ========================================================
echo   LINKLE - SYNC GLOBAL DATABASE FROM GITHUB
echo ========================================================
echo.
echo Downloading the 256 global shards built by GitHub Actions...
echo.
git pull origin main
if %errorlevel% neq 0 (
  echo.
  echo [ERROR] Could not pull from GitHub. Make sure the GitHub Action finished first.
  pause
  exit /b 1
)

echo.
echo ========================================================
echo   SYNC COMPLETE!
echo   You can now double-click 2_RUN_LOCAL.bat to play locally!
echo ========================================================
pause
