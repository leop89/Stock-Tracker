@echo off
rem Runs one desk command with your saved paper keys, for example:  desk fetch.py SPY
rem The keys exist only while the command runs.
setlocal DisableDelayedExpansion
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" echo Run setup first.& exit /b 1
if not exist "%USERPROFILE%\alpaca-paper.xml" echo No saved keys. Run setup first.& exit /b 1
for /f "usebackq tokens=1,2" %%a in (`powershell -NoProfile -Command "$c = Import-Clixml ($env:USERPROFILE + '\alpaca-paper.xml'); $c.UserName + ' ' + $c.GetNetworkCredential().Password"`) do set "ALPACA_KEY=%%a"& set "ALPACA_SECRET=%%b"
".venv\Scripts\python.exe" %*
exit /b %ERRORLEVEL%
