@echo off
cd /d "%~dp0"
python -m tools.launch
if errorlevel 1 pause
