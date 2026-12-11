@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  py -3 -m venv .venv
  if errorlevel 1 goto fail
)
set "PY=.venv\Scripts\python.exe"
"%PY%" -c "import playwright.sync_api; from zoneinfo import ZoneInfo; ZoneInfo('America/New_York')" 2>nul
if errorlevel 1 (
  "%PY%" -m pip install -r requirements.txt
  if errorlevel 1 goto fail
)
"%PY%" start_windows.py
if errorlevel 1 goto fail
pause
exit /b 0
:fail
echo Check the error above. Python 3.10+ and Microsoft Edge are needed.
pause
exit /b 1
