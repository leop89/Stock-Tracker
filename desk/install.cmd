@echo off
rem Installs the whole desk on a Windows PC: Python and Git if missing, the desk itself, your paper keys
rem and a first set of prices. Safe to run again. It asks before anything that needs your say.
title Desk setup
setlocal
call :refresh

echo Checking Python...
call :python
if not errorlevel 1 goto git
echo Python 3.12 or newer is missing. Windows may ask you to agree to the install.
winget install -e --id Python.Python.3.13 --source winget
call :refresh
call :python
if errorlevel 1 echo Python didn't install. Get it from https://www.python.org/downloads/ and run this again.& goto fail

:git
echo Checking Git...
where git >nul 2>nul && goto files
echo Git is missing. Windows may ask you to agree to the install.
winget install -e --id Git.Git --source winget
call :refresh
where git >nul 2>nul || (echo Git didn't install. Get it from https://git-scm.com/download/win and run this again.& goto fail)

:files
cd /d "%USERPROFILE%"
if exist "Stock-Tracker\.git" (
  echo Updating the desk...
  git -C Stock-Tracker pull -q --ff-only
) else (
  echo Downloading the desk...
  git clone -q --depth 1 https://github.com/leop89/Stock-Tracker
)
if errorlevel 1 echo The download failed. Check your internet connection and run this again.& goto fail
cd Stock-Tracker\desk || goto fail
call setup.cmd %1
if errorlevel 1 goto fail
if "%~1"=="nokeys" exit /b 0
echo.
echo Getting your first prices...
call desk.cmd fetch.py SPY
echo.
echo Finished. You can type desk commands here, for example:  desk fetch.py AAPL
cmd /k
exit /b 0

:python
py -3 -c "import sys; sys.exit(sys.version_info < (3, 12))" >nul 2>nul && exit /b 0
python -c "import sys; sys.exit(sys.version_info < (3, 12))" >nul 2>nul
exit /b %ERRORLEVEL%

:refresh
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"`) do set "PATH=%PATH%;%%p"
exit /b 0

:fail
echo.
echo It stopped before finishing. Take a photo of this window if you want help. Make sure your keys aren't in it.
if not "%~1"=="nokeys" pause
exit /b 1
