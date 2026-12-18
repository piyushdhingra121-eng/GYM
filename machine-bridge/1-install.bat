@echo off
rem Installs the one part this program needs. Run it once, on the computer in the gym.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed on this computer.
  echo Go to https://nodejs.org , download the "LTS" version, install it, then double-click this file again.
  echo.
  pause
  exit /b 1
)
echo Installing (needs the internet, takes about a minute)...
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo The install did not work. Check the internet connection and try again.
  pause
  exit /b 1
)
echo.
echo Done. Next: double-click 2-setup.bat
echo.
pause
