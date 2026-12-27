@echo off
cd /d "%~dp0"
where docker >nul 2>nul || (echo Once Docker Desktop kurup acin: https://www.docker.com/products/docker-desktop/ & pause & exit /b 1)
if not exist .env powershell -NoProfile -Command "$r={ [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N') }; Set-Content .env ('JWT_SECRET=' + (& $r)), ('POSTGRES_PASSWORD=' + (& $r))"
docker compose up -d --build || (echo Baslatilamadi. Docker Desktop acik mi? & pause & exit /b 1)
start http://localhost:3000
