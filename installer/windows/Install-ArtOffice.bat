@echo off
title ArtOffice Lightweight Online Installer
echo ============================================================
echo   ArtOffice Suite — Lightweight Online Setup (v1.0.0)
echo ============================================================
echo.
set "TARGET=%LOCALAPPDATA%\ArtOffice"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0ArtOfficeBootstrapper.ps1" -InstallDir "%TARGET%" %*
if %errorlevel% neq 0 (
  echo.
  echo Installation encountered an error. Please check your connection and try again.
  pause
  exit /b 1
)
echo.
echo Installation complete! Launching ArtOffice...
start "" "%TARGET%\ArtOffice.cmd"
