@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
if not exist "%ROOT%\runtime" mkdir "%ROOT%\runtime"

rem بلا pause: المشغّل مخفي، وأي انتظار لإدخال لوحة المفاتيح يُعلّقنه بلا نافذة.
(
  echo %DATE% %TIME% Stopping MIYAR app and pump tool ...
  powershell -NoProfile -WindowStyle Hidden -Command "foreach ($p in 3000,8501) { Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } }"
  echo Stopped. PostgreSQL is left running to protect your data.
) >> "%ROOT%\runtime\shutdown.log" 2>&1
endlocal
