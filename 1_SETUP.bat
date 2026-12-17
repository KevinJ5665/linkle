@echo off
title Linkle - Step 1: First-Time Setup
color 0A
echo ========================================================
echo   LINKLE - STEP 1: FIRST-TIME SETUP
echo ========================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is NOT installed on this PC.
  echo Please download and install Node.js LTS from: https://nodejs.org
  echo After installing, restart your PC and run this file again.
  pause
  exit /b 1
)

where git >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Git is NOT installed on this PC.
  echo Please download and install Git from: https://git-scm.com/download/win
  echo After installing, run this file again.
  pause
  exit /b 1
)

echo [OK] Node.js found:
node -v
echo [OK] Git found:
git --version
echo.
echo Installing lightweight frontend packages (takes ~20 seconds)...
call npm install
if %errorlevel% neq 0 (
  echo.
  echo [ERROR] npm install failed. Check your internet connection and retry.
  pause
  exit /b 1
)

echo.
echo ========================================================
echo   SETUP COMPLETE!
echo   Next Step: Double-click 3_PUBLISH_TO_GITHUB.bat
echo   (Your global database will build in the cloud for free!)
echo ========================================================
pause
