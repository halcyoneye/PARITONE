@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
if not exist ".build\typography-local\fonts\local-typography\manifest.json" exit /b 1
set "PARITONE_LOCAL_TYPOGRAPHY=1"
start "PARITONE" "%CD%\node_modules\electron\dist\electron.exe" "%CD%"
