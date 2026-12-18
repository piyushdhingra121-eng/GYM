@echo off
rem A read-only test: nothing is changed on the machine or in the database.
cd /d "%~dp0"
node bridge.mjs check
echo.
pause
