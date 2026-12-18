@echo off
rem Asks where the fingerprint machine and the database are, and saves the answers in the .env file.
cd /d "%~dp0"
node bridge.mjs setup
echo.
pause
