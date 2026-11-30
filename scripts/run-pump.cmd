@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
cd /d "%ROOT%\pump-sizing"
if not exist "%ROOT%\runtime" mkdir "%ROOT%\runtime"
title MIYAR / PUMP DESK

(
  echo %DATE% %TIME% Starting pump sizing tool from %ROOT%\pump-sizing
  "%ROOT%\pump-sizing\.venv\Scripts\python.exe" -m streamlit run app.py --server.port 8501
) >> "%ROOT%\runtime\pump.log" 2>&1
endlocal
