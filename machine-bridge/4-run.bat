@echo off
rem Keeps copying new check-ins from the machine into the app. Leave this window open (minimise it).
cd /d "%~dp0"
title Alpha Elite - copying check-ins (leave open)
:again
node bridge.mjs sync
echo.
echo The program stopped. Starting again in 15 seconds. (Close this window to stop it for good.)
timeout /t 15 >nul
goto again
