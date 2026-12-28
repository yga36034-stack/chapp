@echo off
cd /d "%~dp0"
docker compose -p chapp up -d --build
if errorlevel 1 (echo HATA) else (echo TAMAM)
pause
