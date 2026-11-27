@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
cd /d "%ROOT%"
set "PATH=C:\Program Files\nodejs;%PATH%"
title MIYAR / APP SERVER
echo Starting MIYAR app from %ROOT%

echo Ensuring design office on port 8501 ...
powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 8501 -State Listen -ErrorAction SilentlyContinue)) { Start-Process -FilePath '%ROOT%\scripts\run-pump.cmd' -WorkingDirectory '%ROOT%\scripts' -WindowStyle Minimized }"

call npm run start
endlocal
