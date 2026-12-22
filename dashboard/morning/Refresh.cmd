@echo off
cd /d "%~dp0"
wsl --cd "%CD%" python3 -B build.py %1
if errorlevel 1 (
 pause
 exit /b 1
)
start "" "%CD%\Morning.html"
