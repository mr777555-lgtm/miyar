@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
cd /d "%ROOT%"
set "PATH=C:\Program Files\nodejs;%PATH%"
if not exist "%ROOT%\runtime" mkdir "%ROOT%\runtime"
title MIYAR / APP SERVER

(
  echo %DATE% %TIME% Starting MIYAR app from %ROOT%
  echo Ensuring design office on port 8501 ...
  powershell -NoProfile -WindowStyle Hidden -Command "if (-not (Get-NetTCPConnection -LocalPort 8501 -State Listen -ErrorAction SilentlyContinue)) { Start-Process -FilePath '%ROOT%\scripts\run-pump.cmd' -WorkingDirectory '%ROOT%\scripts' -WindowStyle Hidden }"
  call npm run start
) >> "%ROOT%\runtime\app.log" 2>&1
endlocal
