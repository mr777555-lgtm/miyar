@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"

set "APP_URL=http://localhost:3000"
if exist "%ROOT%\.env" (
  for /f "usebackq tokens=1,* delims==" %%A in ("%ROOT%\.env") do (
    if /i "%%A"=="NEXTAUTH_URL" set "APP_URL=%%B"
  )
)
set "APP_URL=%APP_URL:"=%"
if not exist "%ROOT%\runtime" mkdir "%ROOT%\runtime"

rem Everything is hidden - no server window before the browser. Logs: runtime\startup.log
(
  echo ============================================
  echo   MIYAR / local startup
  echo   Root: %ROOT%
  echo   URL:  %APP_URL%
  echo ============================================

  echo [1/3] PostgreSQL ...
  powershell -NoProfile -WindowStyle Hidden -Command "if (-not (Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue)) { & '%ROOT%\runtime\pg\bin\pg_ctl.exe' -D '%ROOT%\runtime\pgdata' -l '%ROOT%\runtime\postgres.log' -o '-p 5432 -h 127.0.0.1' start }"

  echo [2/3] Main app - port 3000 ...
  powershell -NoProfile -WindowStyle Hidden -Command "if (-not (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue)) { Start-Process -FilePath '%ROOT%\scripts\run-app.cmd' -WorkingDirectory '%ROOT%\scripts' -WindowStyle Hidden }"

  echo [3/3] Pump sizing tool - port 8501 ...
  powershell -NoProfile -WindowStyle Hidden -Command "if (-not (Get-NetTCPConnection -LocalPort 8501 -State Listen -ErrorAction SilentlyContinue)) { Start-Process -FilePath '%ROOT%\scripts\run-pump.cmd' -WorkingDirectory '%ROOT%\scripts' -WindowStyle Hidden }"

  echo Waiting for the app before opening the browser ...
  powershell -NoProfile -WindowStyle Hidden -Command "$deadline=(Get-Date).AddSeconds(45); while ((Get-Date) -lt $deadline) { try { $r=Invoke-WebRequest -UseBasicParsing -Uri '%APP_URL%' -TimeoutSec 2 -ErrorAction Stop; if ($r.StatusCode -lt 500) { break } } catch { Start-Sleep -Milliseconds 700 } }; Start-Process '%APP_URL%'"
  echo Done. Browser opened at %APP_URL%
) >> "%ROOT%\runtime\startup.log" 2>&1
endlocal
