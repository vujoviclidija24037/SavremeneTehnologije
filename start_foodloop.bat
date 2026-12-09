@echo off
cd /d "%~dp0"
echo FoodLoop server se pokrece na http://localhost:8000
start "" http://localhost:8000
py -3 server.py
if errorlevel 1 python server.py
pause
