@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js is not installed or is not available in PATH.
  pause
  exit /b 1
)
node scripts\local-server.cjs start
if errorlevel 1 (
  echo.
  echo SAND could not be started. See the message above.
  pause
  exit /b 1
)
echo.
echo Open http://localhost:3000/admin/login in your browser.
echo Run stop.bat when you are finished.
pause
