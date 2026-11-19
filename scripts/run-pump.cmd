@echo off
cd /d "C:\Users\maldb\zatca-pos\pump-sizing"
title MIYAR / PUMP DESK
echo Starting pump sizing tool on http://localhost:8501
"C:\Users\maldb\zatca-pos\pump-sizing\.venv\Scripts\python.exe" -m streamlit run app.py --server.port 8501
