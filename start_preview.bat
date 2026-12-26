@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion

cd /d "%~dp0"

set "PORT=6280"
set "HOST=127.0.0.1"
set "OPEN_BROWSER=1"

for %%A in (%*) do (
  if /I "%%~A"=="--no-open" (
    set "OPEN_BROWSER=0"
  ) else if "!GOT_PORT!"=="" (
    set "PORT=%%~A"
    set "GOT_PORT=1"
  ) else if "!GOT_HOST!"=="" (
    set "HOST=%%~A"
    set "GOT_HOST=1"
  )
)

set "PY=%~dp0tools\.venv\Scripts\python.exe"
if not exist "%PY%" (
  set "PY=python"
)

if "%HOST%"=="127.0.0.1" (
  set "DISP_HOST=localhost"
) else (
  set "DISP_HOST=%HOST%"
)

echo.
echo   Petalwake Local Preview Server
echo   ------------------------------
echo   Python  : %PY%
echo   Title   : http://%DISP_HOST%:%PORT%/
echo   Play    : http://%DISP_HOST%:%PORT%/?play
echo.
echo   Press Ctrl+C or close this window to stop.
echo.

if "%OPEN_BROWSER%"=="1" (
  start "" "http://%DISP_HOST%:%PORT%/?play"
)

"%PY%" "%~dp0tools\serve.py" %PORT% %HOST%
if errorlevel 1 (
  echo.
  echo   Server exited with an error.
  pause
)
