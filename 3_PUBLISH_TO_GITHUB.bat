@echo off
title Linkle - Publish to GitHub
color 0E
echo ========================================================
echo   LINKLE - PUBLISH TO GITHUB
echo ========================================================
echo.

if not exist "package.json" (
  echo [ERROR] You are running this from the wrong folder!
  echo Copy all extracted files INTO your main E:\Codegame\linkle folder first,
  echo then double-click 3_PUBLISH_TO_GITHUB.bat from inside E:\Codegame\linkle.
  pause
  exit /b 1
)

where git >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Git is not installed. Download from https://git-scm.com/download/win
  pause
  exit /b 1
)

set "GIT_NAME="
set "GIT_EMAIL="
for /f "delims=" %%i in ('git config --global user.name 2^>nul') do set "GIT_NAME=%%i"
for /f "delims=" %%i in ('git config --global user.email 2^>nul') do set "GIT_EMAIL=%%i"
if not "%GIT_NAME%"=="" if not "%GIT_EMAIL%"=="" goto check_repo

echo First-time Git setup: enter your name and GitHub email.
set /p NEW_NAME="Your Name: "
set /p NEW_EMAIL="Your GitHub Email: "
git config --global user.name "%NEW_NAME%"
git config --global user.email "%NEW_EMAIL%"

:check_repo
if not exist ".git" (
  echo Initializing Git repository...
  git init -b main
)

git remote get-url origin >nul 2>nul
if %errorlevel% equ 0 goto do_push

echo.
set /p REPO_URL="Paste your GitHub repository URL: "
if "%REPO_URL%"=="" (
  echo [ERROR] No URL entered. Exiting.
  pause
  exit /b 1
)
git remote add origin "%REPO_URL%"

:do_push
echo.
echo Saving your local changes...
git add .
git commit -m "Upgrade Linkle: Mobile UX, Clickable Character Bios, All-India DHH/Punjabi/Creators, Zero En-Dashes"

echo.
echo Syncing with latest cloud build before pushing...
git pull --rebase origin main

echo.
echo Uploading to GitHub...
git push -u origin main

if %errorlevel% neq 0 (
  echo.
  echo [TIP] If nothing changed since your last push, you are already up to date.
  pause
  exit /b 1
)

echo.
echo ========================================================
echo   UPLOADED TO GITHUB!
echo   Next Step:
echo   1. Open https://github.com/KevinJ5665/linkle/actions
echo   2. Click "Build Linkle Knowledge Graph" -^> "Run workflow"
echo   3. Wait ~2-3 minutes - Vercel will auto-update your live site!
echo ========================================================
pause
