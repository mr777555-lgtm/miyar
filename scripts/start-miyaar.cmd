@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"

rem أي تشغيل مباشر لهذا الملف (مثل اختصار قديم) يُحوَّل إلى المشغّل الرسومي،
rem فلا تظهر نافذة cmd قبل التطبيق. المشغّل يضبط المتغير قبل استدعاء هذا الملف.
if not defined MIYAR_FROM_LAUNCHER (
  if exist "%~dp0..\miyar.exe" (
    set "MIYAR_FROM_LAUNCHER=1"
    start "" "%~dp0..\miyar.exe"
    exit /b 0
  )
)

set "APP_URL=http://localhost:3000"
if exist "%ROOT%\.env" (
  for /f "usebackq tokens=1,* delims==" %%A in ("%ROOT%\.env") do (
    if /i "%%A"=="NEXTAUTH_URL" set "APP_URL=%%B"
  )
)
set "APP_URL=%APP_URL:"=%"
if not exist "%ROOT%\runtime" mkdir "%ROOT%\runtime"
set "LOG=%ROOT%\runtime\startup.log"

rem كل عملية مخفية: لا تظهر وحدة تحكم للسيرفر قبل المتصفح.
rem السجل يُكتب سطراً بسطر (لا إعادة توجيه لكتلة كاملة) حتى لا يحتفظ PostgreSQL
rem بمقبض الملف ويمنع الإقلاع التالي من الكتابة فيه.
call :log "============================================"
call :log "  MIYAR / local startup"
call :log "  Root: %ROOT%"
call :log "  URL:  %APP_URL%"
call :log "============================================"

call :log "[1/3] PostgreSQL ..."
powershell -NoProfile -WindowStyle Hidden -Command "if (-not (Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue)) { & '%ROOT%\runtime\pg\bin\pg_ctl.exe' -D '%ROOT%\runtime\pgdata' -l '%ROOT%\runtime\postgres.log' -o '-p 5432 -h 127.0.0.1' start }" >> "%ROOT%\runtime\pgctl.log" 2>&1

call :log "[2/3] Main app - port 3000 ..."
powershell -NoProfile -WindowStyle Hidden -Command "if (-not (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue)) { Start-Process -FilePath '%ROOT%\scripts\run-app.cmd' -WorkingDirectory '%ROOT%\scripts' -WindowStyle Hidden }" >nul 2>&1

call :log "[3/3] Pump sizing tool - port 8501 ..."
powershell -NoProfile -WindowStyle Hidden -Command "if (-not (Get-NetTCPConnection -LocalPort 8501 -State Listen -ErrorAction SilentlyContinue)) { Start-Process -FilePath '%ROOT%\scripts\run-pump.cmd' -WorkingDirectory '%ROOT%\scripts' -WindowStyle Hidden }" >nul 2>&1

call :log "Waiting for the app before opening the browser ..."
powershell -NoProfile -WindowStyle Hidden -Command "$deadline=(Get-Date).AddSeconds(45); while ((Get-Date) -lt $deadline) { try { $r=Invoke-WebRequest -UseBasicParsing -Uri '%APP_URL%' -TimeoutSec 2 -ErrorAction Stop; if ($r.StatusCode -lt 500) { break } } catch { Start-Sleep -Milliseconds 700 } }; Start-Process '%APP_URL%'" >nul 2>&1
call :log "Done. Browser opened at %APP_URL%"
exit /b 0

:log
>>"%LOG%" echo %~1
exit /b 0
