@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
cd /d "%ROOT%\pump-sizing"
title MIYAR / PUMP DESK
echo Starting pump sizing tool from %ROOT%\pump-sizing
"%ROOT%\pump-sizing\.venv\Scripts\python.exe" -m streamlit run app.py --server.port 8501
endlocal
