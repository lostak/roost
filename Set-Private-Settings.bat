@echo off
REM ===== Roost private settings =====
REM Double-click to set where the Contact form sends feedback (your Make / Slack webhook URLs) and
REM the developer-mode password. They're saved to .env in this folder (gitignored, never uploaded);
REM the password is stored only as a hash. Press Enter at a question to keep what's there.

cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo   Node.js was not found on your PATH.
  echo   Install the LTS build from https://nodejs.org/ then run this again.
  echo.
  pause
  exit /b 1
)
node localsecrets.js setup --dir "%~dp0."
pause
