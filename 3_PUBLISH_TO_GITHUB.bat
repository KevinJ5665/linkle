@echo off
title Linkle - Publish to GitHub
color 0E
echo ========================================================
echo   LINKLE - PUBLISH TO GITHUB
echo ========================================================
echo.

where git >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Git is not installed. Download from https://git-scm.com/download/win
  pause
  exit /b 1
)

for /f "delims=" %%i in ('git config --global user.name 2^>nul') do set GIT_NAME=%%i
if "%GIT_NAME%"=="" (
  echo First-time Git setup: enter your name and GitHub email.
  set /p NEW_NAME="Your Name: "
  set /p NEW_EMAIL="Your GitHub Email: "
  git config --global user.name "%NEW_NAME%"
  git config --global user.email "%NEW_EMAIL%"
)

if not exist ".git" (
  echo Initializing Git repository...
  git init -b main
)

git remote get-url origin >nul 2>nul
if %errorlevel% neq 0 (
  echo.
  echo Create a brand-new EMPTY repository on https://github.com/new
  echo (Do NOT check README or .gitignore on GitHub.)
  echo.
  set /p REPO_URL="Paste your GitHub repository URL (e.g. https://github.com/username/linkle.git): "
  if "%REPO_URL%"=="" (
    echo [ERROR] No URL entered. Exiting.
    pause
    exit /b 1
  )
  git remote add origin "%REPO_URL%"
)

echo.
echo Saving and uploading your project to GitHub...
git add .
git commit -m "Linkle production update"
git push -u origin main

if %errorlevel% neq 0 (
  echo.
  echo [TIP] If GitHub asked to sign in, complete login in the popup and run this file once more.
  echo [TIP] If nothing changed since your last push, you are already up to date.
  pause
  exit /b 1
)

echo.
echo ========================================================
echo   UPLOADED TO GITHUB!
echo   Next Step:
echo   1. Open your GitHub repo in your browser
echo   2. Click the "Actions" tab
echo   3. Click "Build Linkle Knowledge Graph" -^> "Run workflow"
echo ========================================================
pause
