@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
cd /d "%ROOT%"
set "PATH=C:\Program Files\nodejs;%PATH%"
title MIYAR / APP SERVER
echo Starting MIYAR app from %ROOT%
call npm run start
endlocal
