@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
echo Stopping MIYAR app and pump tool ...
powershell -NoProfile -Command "foreach ($p in 3000,8501) { Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } }"
echo Stopped. PostgreSQL is left running to protect your data.
echo To stop the database: "%ROOT%\runtime\pg\bin\pg_ctl.exe" -D "%ROOT%\runtime\pgdata" -m fast stop
endlocal
pause
