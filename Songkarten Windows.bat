@echo off
rem Doppelklick startet Songkarten unter Windows.
chcp 65001 >nul
title Songkarten
cd /d "%~dp0generator"
call :probiere "%USERPROFILE%\anaconda3\python.exe"
call :probiere "%USERPROFILE%\miniconda3\python.exe"
call :probiere "%LOCALAPPDATA%\anaconda3\python.exe"
call :probiere "%LOCALAPPDATA%\miniconda3\python.exe"
call :probiere "%ProgramData%\anaconda3\python.exe"
call :probiere "%ProgramData%\miniconda3\python.exe"
call :probiere py
call :probiere python
if defined GEFUNDEN goto starten
echo Songkarten braucht Python 3.11 oder neuer.
echo Lade es hier und starte danach noch einmal: https://www.python.org/downloads/
pause
exit /b 1

:starten
"%GEFUNDEN%" start.py %*
if errorlevel 1 pause
exit /b

:probiere
if defined GEFUNDEN exit /b
"%~1" -c "import sys; sys.exit(sys.version_info < (3, 11))" >nul 2>&1
if not errorlevel 1 set "GEFUNDEN=%~1"
exit /b
