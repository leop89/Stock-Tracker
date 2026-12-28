@echo off
rem Sets up the desk on Windows: Python parts, your paper keys, and a connection check.
rem Safe to run again, for example to replace your keys.
setlocal
cd /d "%~dp0"
set "PY=py -3"
where py >nul 2>nul || set "PY=python"
%PY% -c "import sys; sys.exit(sys.version_info < (3, 12))" >nul 2>nul
if errorlevel 1 echo Python 3.12 or newer is needed. Get it from https://www.python.org/downloads/ and run this again.& goto fail
echo Setting up. This takes a minute...
if not exist ".venv\Scripts\python.exe" %PY% -m venv .venv
".venv\Scripts\python.exe" -m pip install -q --disable-pip-version-check -r requirements.txt
if errorlevel 1 echo Installing failed. Check your internet connection and run this again.& goto fail
if "%~1"=="nokeys" exit /b 0
echo.
echo Now your Alpaca PAPER keys. They are encrypted for your Windows account and stay on this PC.
echo To paste, right-click or press Ctrl+V. The secret stays hidden.
powershell -NoProfile -Command "$k = (Read-Host 'Paper key').Trim(); $s = Read-Host 'Secret' -AsSecureString; if (-not $k -or $s.Length -eq 0) { exit 1 }; New-Object System.Management.Automation.PSCredential($k, $s) | Export-Clixml ($env:USERPROFILE + '\alpaca-paper.xml')"
if errorlevel 1 echo The keys were not saved. Run this again.& goto fail
echo.
call "%~dp0desk.cmd" alpaca.py
if errorlevel 1 goto fail
echo.
echo All set. Next, type:  desk fetch.py SPY
exit /b 0
:fail
exit /b 1
