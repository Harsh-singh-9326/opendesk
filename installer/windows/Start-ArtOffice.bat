@echo off
title ArtOffice Suite — Launching...
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ArtOffice] Node.js 20+ is required. Opening https://nodejs.org ...
  start https://nodejs.org
  pause
  exit /b 1
)
node "apps\desktop\server\launch.js" %*
