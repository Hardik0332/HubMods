@echo off
rem Starts HubMods. The first time, it also prepares the Python packages it needs.
cd /d "%~dp0"
if exist ".venv\ready" goto start

echo Preparing HubMods. This happens once and takes a minute or two.
python -m venv .venv || goto nopython
".venv\Scripts\python.exe" -m pip install --quiet --disable-pip-version-check -r requirements.txt || goto failed
echo ok> ".venv\ready"

:start
start "" ".venv\Scripts\pythonw.exe" HubMods.pyw %*
exit /b 0

:nopython
echo.
echo Python was not found. Install Python 3.12 or later from python.org and try again.
pause
exit /b 1

:failed
echo.
echo The packages could not be installed. Check your internet connection and try again.
pause
exit /b 1
