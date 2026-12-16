@echo off
title TaleCloud - Local Dev Server
color 0A
cd /d "%~dp0"

echo.
echo  ==========================================
echo    TaleCloud  -  Local Development Server
echo  ==========================================
echo.

REM ---- 1. Node.js check ----
where node >nul 2>nul
if errorlevel 1 (
  echo  [X] Node.js found na. Please install Node.js LTS first.
  echo      Download: https://nodejs.org
  echo.
  pause
  exit /b 1
)
for /f "delims=" %%v in ('node -v') do set NODEVER=%%v
echo  [OK] Node.js %NODEVER% found.

REM ---- 2. .env check ----
if not exist ".env" (
  if exist ".env.example" (
    copy /Y ".env.example" ".env" >nul
    echo  [OK] .env created from .env.example
  ) else (
    echo  [!] .env.example missing - skipping .env creation.
  )
) else (
  echo  [OK] .env already exists.
)

REM ---- 3. node_modules check ----
if not exist "node_modules" (
  echo.
  echo  [..] Installing packages. First time only - may take 2-5 minutes...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo  [X] npm install failed. Check your internet connection.
    echo.
    pause
    exit /b 1
  )
  echo.
  echo  [OK] Packages installed.
)

echo.
echo  ------------------------------------------
echo    Server start hocche...
echo    Browser e khulbe: http://localhost:5173
echo    Bondho korte: ei window te Ctrl+C chapun
echo  ------------------------------------------
echo.

start "" http://localhost:5173
call npm run dev

echo.
echo  Server bondho hoyeche.
pause
