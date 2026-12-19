@echo off
rem The panic button: switches everybody on again at the machine and turns "Stop members whose plan has expired" off in the website.
cd /d "%~dp0"
node bridge.mjs release
echo.
pause
