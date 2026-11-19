@echo off
setlocal
set "ROOT=C:\Users\maldb\zatca-pos"
echo ============================================
echo   MIYAR / local startup
echo ============================================

echo [1/3] PostgreSQL ...
powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue)) { & '%ROOT%\runtime\pg\bin\pg_ctl.exe' -D '%ROOT%\runtime\pgdata' -l '%ROOT%\runtime\postgres.log' -o '-p 5432 -h 127.0.0.1' start }"

echo [2/3] Main app (port 3000) ...
powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue)) { Start-Process -FilePath '%ROOT%\scripts\run-app.cmd' -WorkingDirectory '%ROOT%\scripts' -WindowStyle Minimized }"

echo [3/3] Pump sizing tool (port 8501) ...
powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 8501 -State Listen -ErrorAction SilentlyContinue)) { Start-Process -FilePath '%ROOT%\scripts\run-pump.cmd' -WorkingDirectory '%ROOT%\scripts' -WindowStyle Minimized }"

powershell -NoProfile -Command "Start-Sleep -Seconds 6; Start-Process 'http://localhost:3000'"
echo Done. Browser opened at http://localhost:3000
endlocal
