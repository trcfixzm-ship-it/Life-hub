@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed yet.
  echo Opening the download page. Install the LTS version, then double-click this file again.
  start https://nodejs.org
  pause
  exit /b
)
node setup.js
pause
