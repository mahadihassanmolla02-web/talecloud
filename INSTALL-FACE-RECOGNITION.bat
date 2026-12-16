@echo off
setlocal
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 (
  echo Python was not found. Install Python 3.10 or 3.11 64-bit and enable Add Python to PATH.
  pause
  exit /b 1
)
python -m pip install --upgrade pip
if errorlevel 1 goto failed
python -m pip install -r server\face-recognition\requirements.txt
if errorlevel 1 goto failed
echo.
echo Face Recognition packages installed. Restart TaleCloud, then open People and click Scan Photos.
echo The first scan downloads the InsightFace model and may take several minutes.
pause
exit /b 0
:failed
echo.
echo Installation failed. See the error above. Python 3.10/3.11 64-bit is recommended.
pause
exit /b 1
