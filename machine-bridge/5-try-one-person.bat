@echo off
rem A test with ONE person you choose: switches them off at the machine for a minute, asks you to try their finger, then switches them on again.
rem Nobody else is touched. It must pass once before the website is allowed to stop expired members.
cd /d "%~dp0"
node bridge.mjs try-one
echo.
pause
