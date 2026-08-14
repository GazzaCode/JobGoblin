@echo off
setlocal

set "ROOT=%~dp0"

where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo Node.js and npm must be installed before starting Job Goblin.
  pause
  exit /b 1
)

if not exist "%ROOT%backend\node_modules" (
  echo Backend dependencies are missing. Run npm install in "%ROOT%backend" first.
  pause
  exit /b 1
)

if not exist "%ROOT%frontend\node_modules" (
  echo Frontend dependencies are missing. Run npm install in "%ROOT%frontend" first.
  pause
  exit /b 1
)

echo Starting Job Goblin backend at http://localhost:4310...
start "Job Goblin Backend" /D "%ROOT%backend" cmd.exe /k npm.cmd run dev

echo Starting Job Goblin frontend at http://localhost:4200...
start "Job Goblin Frontend" /D "%ROOT%frontend" cmd.exe /k npm.cmd start

echo Job Goblin is starting. Open http://localhost:4200 in your browser.
