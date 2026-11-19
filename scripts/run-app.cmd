@echo off
cd /d "C:\Users\maldb\zatca-pos"
set "PATH=C:\Program Files\nodejs;%PATH%"
title MIYAR / APP SERVER
echo Starting MIYAR app on http://localhost:3000
call npm run start
